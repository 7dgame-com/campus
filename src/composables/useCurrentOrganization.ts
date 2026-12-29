import { computed, readonly, ref, watch } from 'vue'
import { listOrganizations, type OrganizationSummary } from '../api'
import { normalizeList } from '../utils/apiData'
import { useAuthSession } from './useAuthSession'
import { usePermissions } from './usePermissions'

const organization = ref<OrganizationSummary | null>(null)
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
let loadPromise: Promise<void> | null = null
const loadedOrganizationContext = ref('')
let revision = 0

function normalizeOrganizationKey(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function matchesOrganization(organization: OrganizationSummary, key: string): boolean {
  const normalizedKey = normalizeOrganizationKey(key)
  const normalizedName = normalizeOrganizationKey(organization.name)

  return normalizedName.toLowerCase() === normalizedKey.toLowerCase()
}

function findOrganization(
  organizations: OrganizationSummary[],
  key: string,
): OrganizationSummary | null {
  return organizations.find((item) => matchesOrganization(item, key)) ?? null
}

async function fetchOrganizationByKey(
  key: string,
  current: () => boolean,
): Promise<OrganizationSummary | null> {
  const { data } = await listOrganizations(key)
  if (!current()) return null
  const organizations = normalizeList<OrganizationSummary>(data)
  const matchedOrganization = findOrganization(organizations, key)
  if (matchedOrganization) return matchedOrganization

  const fallbackResponse = await listOrganizations()
  return findOrganization(normalizeList<OrganizationSummary>(fallbackResponse.data), key)
}

export function useCurrentOrganization() {
  const { user, isAuthenticated } = useAuthSession()
  const { currentOrganizationId, currentOrganizationName, currentOrganizationTitle } =
    usePermissions()

  const organizationName = computed(() => normalizeOrganizationKey(currentOrganizationName.value))
  const organizationContextSignature = computed(() =>
    JSON.stringify([
      isAuthenticated.value,
      user.value?.id,
      organizationName.value,
      currentOrganizationId.value,
      currentOrganizationTitle.value,
    ]),
  )
  // Never expose a previous lookup while the next watcher or view is mounting.
  const scopedOrganization = computed(() =>
    loadedOrganizationContext.value === organizationContextSignature.value
      ? organization.value
      : null,
  )
  const organizationId = computed(
    () => currentOrganizationId.value ?? scopedOrganization.value?.id ?? null,
  )
  const organizationTitle = computed(() => {
    const resolvedTitle =
      currentOrganizationId.value === null ||
      scopedOrganization.value?.id === currentOrganizationId.value
        ? scopedOrganization.value?.title
        : ''
    return (
      resolvedTitle ||
      normalizeOrganizationKey(currentOrganizationTitle.value) ||
      organizationName.value ||
      (organizationId.value === null ? '' : `组织 #${organizationId.value}`)
    )
  })

  const hostOrganization = computed<OrganizationSummary | null>(() => {
    const id = currentOrganizationId.value
    const key = organizationName.value
    if (id === null) return null

    const title = normalizeOrganizationKey(currentOrganizationTitle.value)
    return {
      id,
      name: key || `organization-${id}`,
      title: title || key || `组织 #${id}`,
    }
  })

  function resetOrganizationState(context: string) {
    revision++
    organization.value = null
    loadedOrganizationContext.value = context
    loaded.value = false
    loading.value = false
    error.value = ''
    loadPromise = null
  }

  async function loadCurrentOrganization(force = false) {
    const key = organizationName.value
    const context = organizationContextSignature.value
    if (context !== loadedOrganizationContext.value) {
      resetOrganizationState(context)
    }

    if (!isAuthenticated.value) return
    if (!force && loadPromise) return loadPromise
    if (!force && loaded.value) return

    const request = ++revision
    const current = () =>
      request === revision && isAuthenticated.value && organizationContextSignature.value === context
    loading.value = true
    error.value = ''

    async function resolveOrganization() {
      if (hostOrganization.value) {
        organization.value = hostOrganization.value
        loaded.value = true
        return
      }

      if (key === '') {
        organization.value = null
        loaded.value = true
        error.value = '当前插件没有组织上下文'
        return
      }

      const sessionOrganization = user.value?.organizations?.find((item) =>
        matchesOrganization(item, key),
      )
      if (sessionOrganization) {
        organization.value = sessionOrganization
        loaded.value = true
        return
      }

      const result = await fetchOrganizationByKey(key, current)
      if (!current()) return
      organization.value = result
      loaded.value = true

      if (!organization.value) {
        error.value = `未找到当前组织：${key}`
      }
    }
    loadPromise = resolveOrganization()
      .catch(() => {
        if (current()) {
          organization.value = null
          loaded.value = false
          error.value = '当前组织加载失败'
        }
      })
      .finally(() => {
        if (request === revision) {
          loading.value = false
          loadPromise = null
        }
      })
    return loadPromise
  }

  watch(organizationContextSignature, (signature) => {
    // All page instances share the same organization. The first observer
    // handles the change, the others reuse its read.
    if (signature === loadedOrganizationContext.value) return
    resetOrganizationState(signature)
    if (hostOrganization.value || organizationName.value) {
      void loadCurrentOrganization()
    }
  })

  return {
    organization: readonly(scopedOrganization),
    organizationId,
    organizationName,
    organizationTitle,
    loading: readonly(loading),
    loaded: readonly(loaded),
    error: readonly(error),
    loadCurrentOrganization,
  }
}
