import { flushPromises, mount } from '@vue/test-utils'
import { AxiosHeaders, type AxiosResponse } from 'axios'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listCampusManagedUsers, listOrganizations } from '../api'
import { clearHostPluginConfig, setHostPluginConfig } from '../composables/useHostPluginContext'
import i18n from '../i18n'
import DashboardView from '../views/DashboardView.vue'

vi.mock('../api', () => ({
  listCampusManagedUsers: vi.fn(),
  listOrganizations: vi.fn(),
}))
vi.mock('../composables/useAuthSession', () => ({
  useAuthSession: () => ({
    user: { value: { id: 9, roles: ['root'], organizations: [] } },
    loaded: { value: true },
    loading: { value: false },
    isAuthenticated: { value: true },
  }),
}))

function response<T>(data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  }
}
const count = (total: number) => response({ pagination: { total } })
const readAccounts = vi.mocked(listCampusManagedUsers)
function dashboard() {
  return mount(DashboardView, {
    global: {
      stubs: { ElTag: true },
      plugins: [i18n],
    },
  })
}

describe('campus dashboard data', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setHostPluginConfig({ organizationId: 11 })
  })
  afterEach(clearHostPluginConfig)

  it('switches scope while the initial count is pending and ignores a late response', async () => {
    const first = Promise.withResolvers<ReturnType<typeof count>>()
    readAccounts.mockReturnValueOnce(first.promise).mockResolvedValueOnce(count(37))
    const page = dashboard()
    try {
      await flushPromises()
      setHostPluginConfig({ organizationId: 22 })
      await flushPromises()
      first.resolve(count(88))
      await flushPromises()
      expect(readAccounts).toHaveBeenCalledTimes(2)
      expect(readAccounts.mock.calls[1][0]?.organization_id).toBe(22)
      expect(readAccounts.mock.calls[0][1]?.aborted).toBe(true)
      expect(page.get('.metric-grid').text()).toContain('37')
      expect(page.get('.metric-grid').text()).not.toContain('88')
    } finally {
      page.unmount()
    }
  })

  it('retains a retry action on failure and distinguishes a verified zero from missing data', async () => {
    readAccounts.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(count(0))
    const page = dashboard()
    try {
      await flushPromises()
      const retry = page.get('[role="alert"] button')
      expect(page.get('[role="alert"]').text()).toContain('暂时无法读取当前组织的账号统计。')
      await Promise.all([retry.trigger('click'), retry.trigger('click')])
      await flushPromises()
      expect(readAccounts).toHaveBeenCalledTimes(2)
      expect(page.find('[role="alert"]').exists()).toBe(false)
      expect(page.findAll('.metric-card strong').map((node) => node.text())).toContain('0')
    } finally {
      page.unmount()
    }
  })

  it('does not misrepresent a page without a total as the account count', async () => {
    readAccounts.mockResolvedValueOnce(response({ data: [] }))
    const page = dashboard()
    try {
      await flushPromises()
      expect(page.get('[role="alert"]').text()).toContain('暂时无法读取当前组织的账号统计。')
      expect(page.findAll('.metric-card strong').map((node) => node.text())).not.toContain('0')
    } finally {
      page.unmount()
    }
  })

  it('retries an unavailable organization before reading its accounts', async () => {
    setHostPluginConfig({ organizationName: 'test-school' })
    vi.mocked(listOrganizations)
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce(
        response({ code: 0, data: [{ id: 47, name: 'test-school', title: '示例学校' }] }),
      )
    readAccounts.mockResolvedValueOnce(count(12))
    const page = dashboard()
    try {
      await flushPromises()
      expect(readAccounts).not.toHaveBeenCalled()
      await page.get('[role="alert"] button').trigger('click')
      await flushPromises()
      expect(readAccounts.mock.calls[0][0]?.organization_id).toBe(47)
      expect(readAccounts).toHaveBeenCalledOnce()
      expect(page.get('.metric-grid').text()).toContain('12')
    } finally {
      page.unmount()
    }
  })

  it('waits for an organization id and aborts a pending read on unmount', async () => {
    const organization = Promise.withResolvers<Awaited<ReturnType<typeof listOrganizations>>>()
    setHostPluginConfig({ organizationName: 'example' })
    vi.mocked(listOrganizations).mockReturnValueOnce(organization.promise)
    readAccounts.mockReturnValueOnce(new Promise(() => {}))
    const page = dashboard()
    await nextTick()
    expect(readAccounts).not.toHaveBeenCalled()
    organization.resolve(response({ code: 0, data: [{ id: 33, name: 'example', title: '示例' }] }))
    await flushPromises()
    page.unmount()
    expect(readAccounts).toHaveBeenCalledTimes(1)
    expect(readAccounts.mock.calls[0][0]?.organization_id).toBe(33)
    expect(readAccounts.mock.calls[0][1]?.aborted).toBe(true)
  })
})
