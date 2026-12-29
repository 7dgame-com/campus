import { nextTick } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.vue'
import { clearHostPluginConfig } from '../composables/useHostPluginContext'

const { routeState, tokenState } = vi.hoisted(() => ({
  routeState: {
    path: '/students',
    fullPath: '/students?grade=1',
    matched: [{}],
    meta: { requiresPermission: 'view-students' },
  },
  tokenState: {
    inIframe: true,
    token: 'stale-token' as string | null,
  },
}))

vi.mock('vue-router', () => ({
  useRoute: () => routeState,
}))

vi.mock('../utils/token', () => ({
  isInIframe: () => tokenState.inIframe,
  getToken: () => tokenState.token,
  setToken: (token: string) => {
    tokenState.token = token
  },
  removeAllTokens: () => {
    tokenState.token = null
  },
}))

vi.mock('../composables/useTheme', () => ({
  setThemeFromConfig: vi.fn(),
}))

const { verifyCurrentToken } = vi.hoisted(() => ({ verifyCurrentToken: vi.fn() }))
vi.mock('../api', () => ({ verifyCurrentToken }))
vi.mock('../composables/usePageFailure', () => ({
  usePageFailure: () => ({ failedRoute: '', retryPage: vi.fn() }),
}))

function mountApp(): VueWrapper {
  return mount(App, {
    global: {
      mocks: {
        $t: (key: string) => key,
      },
      stubs: {
        RouterView: {
          template: '<div data-test="route-view" />',
        },
        Transition: false,
      },
    },
  })
}

function dispatchInit() {
  window.dispatchEvent(
    new MessageEvent('message', {
      source: window.parent,
      origin: 'http://localhost:3001',
      data: {
        type: 'INIT',
        id: 'init-campus',
        payload: {
          token: 'fresh-token',
          config: {
            organizationId: 1,
            organizationName: 'msc',
            organizationTitle: '澳门科学馆',
            hostContext: {
              pluginId: 'campus',
              group: 'org:msc',
            },
          },
        },
      },
    }),
  )
}

describe('App handshake gate', () => {
  let wrapper: VueWrapper | null = null

  beforeEach(() => {
    vi.stubGlobal('parent', { postMessage: vi.fn() })
    verifyCurrentToken.mockReset().mockResolvedValue({ data: { id: 1, username: 'test', roles: ['root'] } })
    routeState.path = '/students'
    tokenState.inIframe = true
    tokenState.token = 'stale-token'
    clearHostPluginConfig()
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    clearHostPluginConfig()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('waits for host config before mounting protected routes even when a token exists', async () => {
    wrapper = mountApp()
    await nextTick()

    expect(wrapper.find('[data-test="route-view"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('pluginSession.connecting')

    expect(verifyCurrentToken).not.toHaveBeenCalled()
    dispatchInit()
    await flushPromises()
    expect(verifyCurrentToken).toHaveBeenCalledTimes(1)
    expect(window.parent.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { event: 'plugin-url-changed', pluginUrl: '/students?grade=1' } }),
      'http://localhost:3001',
    )

    expect(wrapper.find('[data-test="route-view"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('pluginSession.connecting')

    window.dispatchEvent(new MessageEvent('message', {
      source: window.parent, origin: 'http://localhost:3001',
      data: { type: 'TOKEN_UPDATE', id: 'logout', payload: { token: '' } },
    }))
    await nextTick()
    expect(tokenState.token).toBeNull()
    expect(wrapper.find('[data-test="route-view"]').exists()).toBe(false)
  })

  it('offers an in-place retry when session verification fails', async () => {
    verifyCurrentToken.mockRejectedValueOnce(new Error('offline'))
    wrapper = mountApp()
    dispatchInit()
    await flushPromises()
    expect(wrapper.text()).toContain('pluginSession.failed')
    expect(wrapper.find('[data-test="route-view"]').exists()).toBe(false)
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(verifyCurrentToken).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-test="route-view"]').exists()).toBe(true)
  })
})
