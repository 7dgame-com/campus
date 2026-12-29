import { beforeEach, describe, expect, it, vi } from 'vitest'

const { listOrganizations, sessionState } = vi.hoisted(() => ({
  listOrganizations: vi.fn(),
  sessionState: {
    fetchSession: vi.fn(),
    isAuthenticated: { value: true },
    loaded: { value: true },
    loading: { value: false },
    user: {
      value: null as null | {
        roles?: string[]
        organizations?: Array<{ id: number; title: string; name: string }>
      },
    },
  },
}))

vi.mock('../api', () => ({
  listOrganizations,
}))

vi.mock('../composables/useAuthSession', () => ({
  useAuthSession: () => ({
    fetchSession: sessionState.fetchSession,
    isAuthenticated: sessionState.isAuthenticated,
    loaded: sessionState.loaded,
    loading: sessionState.loading,
    user: sessionState.user,
  }),
}))

async function loadComposables() {
  vi.resetModules()
  const currentOrganization = await import('../composables/useCurrentOrganization')
  const hostPluginContext = await import('../composables/useHostPluginContext')
  return { ...currentOrganization, ...hostPluginContext }
}

describe('useCurrentOrganization', () => {
  beforeEach(() => {
    listOrganizations.mockReset()
    sessionState.fetchSession.mockReset()
    sessionState.isAuthenticated.value = true
    sessionState.loaded.value = true
    sessionState.loading.value = false
    sessionState.user.value = null
  })

  it('ignores replies from the old group after the host supplies a new organization', async () => {
    const first = Promise.withResolvers<unknown>()
    listOrganizations.mockReturnValueOnce(first.promise)
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({ organizationName: 'first' })
    const org = useCurrentOrganization()
    const old = org.loadCurrentOrganization()
    setHostPluginConfig({
      organizationId: 22,
      organizationName: 'second',
      organizationTitle: '第二校区',
    })
    await org.loadCurrentOrganization()
    first.resolve({ data: [{ id: 11, name: 'first', title: '第一校区' }] })
    await old
    expect(org.organization.value?.id).toBe(22)
    expect(org.organizationTitle.value).toBe('第二校区')
    expect(org.error.value).toBe('')
  })

  it('does not start a fallback lookup or release a newer read after a context change', async () => {
    const first = Promise.withResolvers<unknown>()
    const second = Promise.withResolvers<unknown>()
    listOrganizations.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({ organizationName: 'first' })
    const org = useCurrentOrganization()
    const other = useCurrentOrganization()
    const old = org.loadCurrentOrganization()
    setHostPluginConfig({ organizationName: 'second' })
    await vi.waitFor(() => expect(listOrganizations).toHaveBeenCalledWith('second'))
    first.resolve({ data: [] })
    await old
    const joined = other.loadCurrentOrganization()
    expect(org.loading.value).toBe(true)
    expect(listOrganizations).toHaveBeenCalledTimes(2)
    second.resolve({ data: [{ id: 22, name: 'second', title: '第二校区' }] })
    await joined
    expect(org.organizationId.value).toBe(22)
    expect(org.loading.value).toBe(false)
  })

  it('keeps the most recent forced read even when the old one fails', async () => {
    const first = Promise.withResolvers<unknown>()
    listOrganizations
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ data: [{ id: 22, name: 'school', title: '新校区' }] })
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({ organizationName: 'school' })
    const org = useCurrentOrganization()
    const old = org.loadCurrentOrganization()
    await org.loadCurrentOrganization(true)
    first.reject(new Error('Old request failed'))
    await old
    expect(org.organizationTitle.value).toBe('新校区')
    expect(org.error.value).toBe('')
  })

  it('does not read the organization directory until the session is verified', async () => {
    sessionState.isAuthenticated.value = false
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({ organizationName: 'example' })
    const org = useCurrentOrganization()
    await org.loadCurrentOrganization()
    expect(listOrganizations).not.toHaveBeenCalled()
    expect(org.organizationId.value).toBeNull()
  })

  it('settles concurrent callers consistently after a failed directory lookup', async () => {
    listOrganizations.mockRejectedValueOnce(new Error('Unavailable'))
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({ organizationName: 'example' })
    const org = useCurrentOrganization()
    await Promise.all([org.loadCurrentOrganization(), org.loadCurrentOrganization()])
    expect(listOrganizations).toHaveBeenCalledOnce()
    expect(org.loading.value).toBe(false)
    expect(org.loaded.value).toBe(false)
    expect(org.error.value).toBe('当前组织加载失败')
  })

  it('reloads the current organization when host organization context arrives later', async () => {
    listOrganizations.mockResolvedValue({
      data: {
        data: [{ id: 1, title: '测试大学', name: 'test' }],
      },
    })

    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    const currentOrganization = useCurrentOrganization()

    await currentOrganization.loadCurrentOrganization()

    expect(currentOrganization.organization.value).toBeNull()
    expect(currentOrganization.error.value).toBe('当前插件没有组织上下文')

    setHostPluginConfig({
      hostContext: {
        pluginId: 'campus',
        group: 'org:test',
      },
    })

    await vi.waitFor(() => {
      expect(currentOrganization.organizationTitle.value).toBe('测试大学')
    })
    expect(listOrganizations).toHaveBeenCalledWith('test')
  })

  it('uses host organization metadata without requiring the organization list API', async () => {
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({
      organizationId: 1,
      organizationName: 'test',
      organizationTitle: '测试大学',
      hostContext: {
        pluginId: 'campus',
        group: 'org:测试大学',
      },
    })

    const currentOrganization = useCurrentOrganization()
    await currentOrganization.loadCurrentOrganization()

    expect(currentOrganization.organization.value).toEqual({
      id: 1,
      name: 'test',
      title: '测试大学',
    })
    expect(currentOrganization.organizationId.value).toBe(1)
    expect(currentOrganization.organizationName.value).toBe('test')
    expect(currentOrganization.organizationTitle.value).toBe('测试大学')
    expect(listOrganizations).not.toHaveBeenCalled()
  })

  it('keeps a host-provided organization id scoped even when no name is available', async () => {
    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({
      organizationId: 7,
      hostContext: {
        pluginId: 'campus',
        group: 'org:public',
      },
    })

    const currentOrganization = useCurrentOrganization()
    await currentOrganization.loadCurrentOrganization()

    expect(currentOrganization.organization.value).toEqual({
      id: 7,
      name: 'organization-7',
      title: '组织 #7',
    })
    expect(currentOrganization.organizationId.value).toBe(7)
    expect(currentOrganization.organizationName.value).toBe('')
    expect(currentOrganization.organizationTitle.value).toBe('组织 #7')
    expect(listOrganizations).not.toHaveBeenCalled()
  })

  it('does not resolve organization title groups as identity keys', async () => {
    listOrganizations
      .mockResolvedValueOnce({
        data: {
          data: [],
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: [{ id: 1, title: '测试大学', name: 'test' }],
        },
      })

    const { setHostPluginConfig, useCurrentOrganization } = await loadComposables()
    setHostPluginConfig({
      hostContext: {
        pluginId: 'campus',
        group: 'org:测试大学',
      },
    })

    const currentOrganization = useCurrentOrganization()
    await currentOrganization.loadCurrentOrganization()

    expect(currentOrganization.organizationId.value).toBeNull()
    expect(currentOrganization.organizationTitle.value).toBe('测试大学')
    expect(listOrganizations).toHaveBeenNthCalledWith(1, '测试大学')
    expect(listOrganizations).toHaveBeenNthCalledWith(2)
  })
})
