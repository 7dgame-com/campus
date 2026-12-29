import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StudentsView from '../views/StudentsView.vue'
import { ElMessageBox } from 'element-plus'
import { clearCampusContent, importCampusSceneZip, previewCampusClearContent, updateCampusUserPassword, uploadCampusResource } from '../api'
import { ensureMainUploadedFile } from '../services/mainFileUpload'

const { ElPagination } = await vi.importActual<typeof import('element-plus')>('element-plus')

const mocks = vi.hoisted(() => {
  const refLike = <T>(value: T) => ({ value, __v_isRef: true as const })
  return {
    organizationId: refLike<number | null>(7),
    organizationName: refLike('school'),
    organizationTitle: refLike('示例学校'),
    organizationError: refLike(''),
    hasPlatformScope: refLike(false),
    canManageAccounts: true,
    loadCurrentOrganization: vi.fn(),
    listCampusManagedUsers: vi.fn(),
    listUsers: vi.fn(),
    routeQuery: {} as Record<string, string>,
    routerPush: vi.fn(),
    routerReplace: vi.fn(),
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: mocks.routeQuery }),
  useRouter: () => ({ push: mocks.routerPush, replace: mocks.routerReplace }),
}))

vi.mock('../composables/useCurrentOrganization', () => ({
  useCurrentOrganization: () => ({
    organizationName: mocks.organizationName,
    organizationId: mocks.organizationId,
    organizationTitle: mocks.organizationTitle,
    error: mocks.organizationError,
    loadCurrentOrganization: mocks.loadCurrentOrganization,
  }),
}))

vi.mock('../composables/usePermissions', () => ({
  usePermissions: () => ({
    can: (permission: string) => permission === 'manage-student-accounts' && mocks.canManageAccounts,
    hasPlatformScope: mocks.hasPlatformScope,
  }),
}))

vi.mock('../services/mainFileUpload', () => ({ ensureMainUploadedFile: vi.fn() }))

vi.mock('../api', () => ({
  clearCampusContent: vi.fn(),
  importCampusSceneZip: vi.fn(),
  listCampusManagedUsers: (...args: unknown[]) => mocks.listCampusManagedUsers(...args),
  listUsers: (...args: unknown[]) => mocks.listUsers(...args),
  previewCampusClearContent: vi.fn(),
  updateCampusUserPassword: vi.fn(),
  uploadCampusResource: vi.fn(),
}))

vi.mock('element-plus', async (importOriginal) => ({
  ...await importOriginal<typeof import('element-plus')>(),
  ElMessage: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
  ElMessageBox: {
    confirm: vi.fn(),
  },
}))

const emptyPage = {
  data: {
    data: [],
    pagination: { total: 0, page: 1, pageSize: 20 },
  },
}

function mountView(realPagination = false) {
  return (realPagination ? mount : shallowMount)(StudentsView, {
    global: {
      components: { ElPagination },
      directives: {
        loading: () => undefined,
      },
      stubs: {
        ElAlert: true,
        ElButton: true,
        ElDialog: true,
        ElForm: true,
        ElFormItem: true,
        ElIcon: true,
        ElInput: {
          name: 'ElInput',
          props: ['modelValue'],
          emits: ['update:modelValue', 'clear', 'keyup'],
          template: '<input />',
        },
        ElPagination: realPagination ? false : {
          name: 'ElPagination',
          props: ['currentPage', 'pageSize', 'total'],
          emits: ['update:currentPage', 'update:pageSize', 'current-change', 'size-change'],
          template: '<div class="pagination-stub" />',
        },
        ElProgress: true,
        ElSkeleton: true,
        ElTable: {
          props: ['data'],
          template: '<div class="table-data">{{ JSON.stringify(data) }}<slot /></div>',
        },
        ElTableColumn: true,
        ElTag: { template: '<span><slot /></span>' },
        ElUpload: true,
        LoginAuditDialog: true,
      },
    },
  })
}

describe('StudentsView automatic statistics scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.organizationId = ref(7)
    mocks.organizationName = ref('school')
    mocks.organizationTitle = ref('示例学校')
    mocks.organizationError = ref('')
    mocks.hasPlatformScope = ref(false)
    mocks.canManageAccounts = true
    mocks.loadCurrentOrganization.mockResolvedValue(undefined)
    mocks.listCampusManagedUsers.mockResolvedValue(emptyPage)
    mocks.listUsers.mockResolvedValue(emptyPage)
    mocks.routeQuery = reactive({})
    mocks.routerPush.mockResolvedValue(undefined)
    mocks.routerReplace.mockResolvedValue(undefined)
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('accepts a single confirmation for the original selection and clears the temporary input', async () => {
    vi.mocked(ElMessageBox.confirm).mockResolvedValueOnce('confirm')
    vi.mocked(updateCampusUserPassword).mockResolvedValueOnce({
      data: { data: { results: [], success_count: 1, failed_count: 0 } },
    } as never)
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.selectedUsers = [{ id: 5, roles: ['user'] }]
    vm.openPasswordDialog()
    vm.temporaryPassword = 'test-only'
    await Promise.all([vm.submitPassword(), vm.submitPassword()])
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(updateCampusUserPassword).toHaveBeenCalledTimes(1)
    expect(updateCampusUserPassword).toHaveBeenCalledWith(expect.objectContaining({
      user_ids: [5], organization_id: 7, operation_scope: 'batch',
    }))
    expect(vm.temporaryPassword).toBe('')
    expect(vm.resultDialogVisible).toBe(true)
    wrapper.unmount()
  })

  it('never assigns an uploaded file to the next organization', async () => {
    let finish!: (value: unknown) => void
    vi.mocked(ensureMainUploadedFile).mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve as (value: unknown) => void
    }))
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.openResourceDialog({ id: 5, roles: ['user'] })
    vm.resourceUploadItems = [{ file: new File(['data'], 'room.png'), type: 'picture' }]
    const pending = vm.submitUploadResource()
    expect(ensureMainUploadedFile).toHaveBeenCalledTimes(1)
    const signal = vi.mocked(ensureMainUploadedFile).mock.calls[0][1].signal
    mocks.organizationId.value = 9
    finish({ filename: 'room.png' })
    await pending
    expect(signal?.aborted).toBe(true)
    expect(uploadCampusResource).not.toHaveBeenCalled()
    expect(vm.resourceDialogVisible).toBe(false)
    expect(vm.resourceUploadItems).toEqual([])
    wrapper.unmount()
  })

  it('does not broaden a selected-account confirmation when a list refresh clears the selection', async () => {
    let confirm!: () => void
    vi.mocked(ElMessageBox.confirm).mockImplementationOnce(() => new Promise((resolve) => {
      confirm = () => resolve('confirm')
    }))
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.selectedUsers = [{ id: 5, roles: ['user'] }]
    vm.openPasswordDialog()
    vm.temporaryPassword = 'test-only'
    const pending = vm.submitPassword()
    expect(ElMessageBox.confirm).toHaveBeenCalledOnce()
    vm.selectedUsers = []
    confirm()
    await pending

    expect(updateCampusUserPassword).not.toHaveBeenCalled()
    expect(vm.passwordDialogVisible).toBe(false)
    expect(vm.temporaryPassword).toBe('')
    wrapper.unmount()
  })

  it('prevents the previous clear preview or confirmation from acting on another organization', async () => {
    let finish!: (value: unknown) => void
    vi.mocked(previewCampusClearContent).mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve as (value: unknown) => void
    }))
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    const pending = vm.openClearDialog({ id: 5, roles: ['user'] })
    mocks.organizationId.value = 9
    await nextTick()
    finish({ data: { data: { user_count: 2 } } })
    await pending
    expect(vm.clearPreview).toBeNull()
    expect(vm.clearDialogVisible).toBe(false)
    expect(vm.activeUser).toBeNull()
    expect(clearCampusContent).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('rejects an old confirmation even when the same organization becomes active again', async () => {
    let confirm!: () => void
    vi.mocked(ElMessageBox.confirm).mockImplementationOnce(() => new Promise((resolve) => {
      confirm = () => resolve('confirm')
    }))
    vi.mocked(previewCampusClearContent).mockResolvedValueOnce({ data: { data: { user_count: 1 } } } as never)
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.openClearDialog({ id: 5, roles: ['user'] })
    const pending = vm.submitClearContent()
    expect(ElMessageBox.confirm).toHaveBeenCalledOnce()
    mocks.organizationId.value = 9
    mocks.organizationId.value = 7
    confirm()
    await pending
    expect(clearCampusContent).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('stops scheduling scene imports when the user leaves the page', async () => {
    vi.mocked(ElMessageBox.confirm).mockResolvedValueOnce('confirm')
    let finish!: (value: unknown) => void
    vi.mocked(importCampusSceneZip).mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve as (value: unknown) => void
    }))
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.selectedUsers = [{ id: 5, roles: ['user'] }, { id: 6, roles: ['user'] }]
    vm.openSceneImportDialog()
    vm.sceneImportFile = new File(['test-only'], 'room.zip')
    const pending = vm.submitImportScene()
    await flushPromises()
    expect(importCampusSceneZip).toHaveBeenCalledTimes(1)
    wrapper.unmount()
    finish({ data: { data: { results: [] } } })
    await pending
    expect(importCampusSceneZip).toHaveBeenCalledTimes(1)
  })

  it('loads organization accounts when the host resolves an organization', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      organization_id: 7,
    })
    expect(mocks.listUsers).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('统计范围：示例学校')
    expect(wrapper.find('el-select-stub').exists()).toBe(false)

    wrapper.unmount()
  })

  it('restores pagination and search state from the plugin URL query', async () => {
    mocks.routeQuery = { page: '3', pageSize: '50', search: 'Alice' }

    const wrapper = mountView()
    await flushPromises()

    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 3,
      pageSize: 50,
      organization_id: 7,
      search: 'Alice',
    })
    expect(wrapper.findComponent({ name: 'ElInput' }).props('modelValue')).toBe('Alice')

    wrapper.unmount()
  })

  it('writes a selected page to the plugin URL before loading it', async () => {
    const wrapper = mountView()
    await flushPromises()
    mocks.listCampusManagedUsers.mockClear()

    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('current-change', 2)
    await flushPromises()

    expect(mocks.routerPush).toHaveBeenCalledWith({
      query: { page: '2' },
    })
    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 2,
      pageSize: 20,
      organization_id: 7,
    })

    wrapper.unmount()
  })

  it('keeps the selected page while loading with the real pagination component', async () => {
    mocks.routeQuery = reactive({ pageSize: '10' })
    mocks.routerPush.mockImplementation(async ({ query }) => {
      for (const key of Object.keys(mocks.routeQuery)) delete mocks.routeQuery[key]
      Object.assign(mocks.routeQuery, query)
    })
    const response = (page: number) => ({
      data: {
        data: [{ id: page, username: `page-${page}`, roles: ['user'] }],
        pagination: { total: 41, page, pageSize: 10 },
      },
    })
    mocks.listCampusManagedUsers.mockResolvedValue(response(1))
    const wrapper = mountView(true)
    try {
      await flushPromises()
      for (const page of [2, 3, 4, 5, 1]) {
        mocks.listCampusManagedUsers.mockClear()
        let resolveRequest!: (value: unknown) => void
        mocks.listCampusManagedUsers.mockImplementation(() => new Promise((resolve) => {
          resolveRequest = resolve
        }))

        await wrapper.get(`[aria-label="page ${page}"]`).trigger('click')
        await flushPromises()

        expect(wrapper.findComponent(ElPagination).props('currentPage')).toBe(page)
        expect(wrapper.findComponent(ElPagination).props('total')).toBe(41)
        expect(mocks.routeQuery.page).toBe(page === 1 ? undefined : String(page))
        expect(mocks.listCampusManagedUsers).toHaveBeenCalledTimes(1)
        expect(mocks.listCampusManagedUsers).toHaveBeenLastCalledWith({
          page, pageSize: 10, organization_id: 7,
        })

        resolveRequest(response(page))
        await flushPromises()
        expect(wrapper.find('.table-data').text()).toContain(`page-${page}`)
        expect(wrapper.findComponent(ElPagination).props('currentPage')).toBe(page)
      }
    } finally {
      wrapper.unmount()
    }
  })

  it('writes the selected page size to the plugin URL and returns to page one', async () => {
    mocks.routeQuery = reactive({ page: '3' })
    const wrapper = mountView()
    await flushPromises()
    mocks.listCampusManagedUsers.mockClear()

    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('size-change', 50)
    await flushPromises()

    expect(mocks.routerPush).toHaveBeenCalledWith({
      query: { pageSize: '50' },
    })
    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 50,
      organization_id: 7,
    })

    wrapper.unmount()
  })

  it('writes an applied search to the plugin URL and request', async () => {
    const wrapper = mountView()
    await flushPromises()
    mocks.listCampusManagedUsers.mockClear()

    const searchInput = wrapper.findComponent({ name: 'ElInput' })
    searchInput.vm.$emit('update:modelValue', ' Alice ')
    await nextTick()
    searchInput.vm.$emit('keyup', new KeyboardEvent('keyup', { key: 'Enter' }))
    await flushPromises()

    expect(mocks.routerPush).toHaveBeenCalledWith({
      query: { search: 'Alice' },
    })
    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      organization_id: 7,
      search: 'Alice',
    })

    wrapper.unmount()
  })

  it('reloads the list when browser history changes any list query', async () => {
    const wrapper = mountView()
    await flushPromises()
    mocks.listCampusManagedUsers.mockClear()

    Object.assign(mocks.routeQuery, {
      page: '4',
      pageSize: '50',
      search: 'Bob',
    })
    await nextTick()
    await flushPromises()

    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 4,
      pageSize: 50,
      organization_id: 7,
      search: 'Bob',
    })

    wrapper.unmount()
  })

  it('loads platform accounts for root only when no organization is declared', async () => {
    mocks.organizationId.value = null
    mocks.organizationName.value = ''
    mocks.organizationTitle.value = ''
    mocks.hasPlatformScope.value = true

    const wrapper = mountView()
    await flushPromises()

    expect(mocks.listUsers).toHaveBeenCalledWith({ page: 1, pageSize: 20 })
    expect(mocks.listCampusManagedUsers).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('统计范围：全平台')
    expect(wrapper.find('el-select-stub').exists()).toBe(false)

    wrapper.unmount()
  })

  it('does not fall back to platform accounts when a declared organization cannot resolve', async () => {
    mocks.organizationId.value = null
    mocks.organizationName.value = 'unresolved-school'
    mocks.organizationTitle.value = '待解析学校'
    mocks.hasPlatformScope.value = false

    const wrapper = mountView()
    await flushPromises()

    expect(mocks.listUsers).not.toHaveBeenCalled()
    expect(mocks.listCampusManagedUsers).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('does not load platform accounts for a non-root user without organization context', async () => {
    mocks.organizationId.value = null
    mocks.organizationName.value = ''
    mocks.organizationTitle.value = ''
    mocks.hasPlatformScope.value = false
    mocks.canManageAccounts = false

    const wrapper = mountView()
    await flushPromises()

    expect(mocks.listUsers).not.toHaveBeenCalled()
    expect(mocks.listCampusManagedUsers).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('keeps an id-only host context inside the declared organization scope', async () => {
    mocks.organizationId.value = 9
    mocks.organizationName.value = ''
    mocks.organizationTitle.value = '组织 #9'
    mocks.hasPlatformScope.value = false

    const wrapper = mountView()
    await flushPromises()

    expect(mocks.listCampusManagedUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      organization_id: 9,
    })
    expect(mocks.listUsers).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('统计范围：组织 #9')

    wrapper.unmount()
  })

  it('clears platform results immediately when the host switches to an unresolved organization', async () => {
    mocks.organizationId.value = null
    mocks.organizationName.value = ''
    mocks.organizationTitle.value = ''
    mocks.hasPlatformScope.value = true
    let resolvePlatformRequest: ((value: unknown) => void) | undefined
    mocks.listUsers.mockImplementationOnce(() => new Promise((resolve) => {
      resolvePlatformRequest = resolve
    }))

    const wrapper = mountView()
    await nextTick()
    await vi.waitFor(() => expect(mocks.listUsers).toHaveBeenCalledTimes(1))

    mocks.organizationName.value = 'unresolved-school'
    mocks.organizationTitle.value = '待解析学校'
    mocks.hasPlatformScope.value = false
    await nextTick()

    resolvePlatformRequest?.({
      data: {
        data: [{ id: 88, username: 'platform-only', roles: ['user'] }],
        pagination: { total: 1, page: 1, pageSize: 20 },
      },
    })
    await flushPromises()

    expect(mocks.listCampusManagedUsers).not.toHaveBeenCalled()
    expect(wrapper.find('.table-data').text()).not.toContain('platform-only')

    wrapper.unmount()
  })
})
