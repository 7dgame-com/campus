import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../utils/token', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/token')>()
  return {
    ...actual,
    isInIframe: vi.fn().mockReturnValue(true),
    requestParentTokenRefresh: vi.fn().mockResolvedValue(null),
  }
})

describe('api token bootstrap', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends organization login filters through the identity proxy with authentication', async () => {
    const { setToken } = await import('../utils/token')
    setToken('campus-test-token')
    const { identityPluginUserApi, listOrganizationLoginEvents } = await import('../api/index')
    const params = { organization_id: 7, start_at: '2026-09-25T16:00:00Z', end_at: '2026-09-26T16:00:00Z', page: 2, pageSize: 20, search: '张同学', role: 'user' as const }
    const originalAdapter = identityPluginUserApi.defaults.adapter
    identityPluginUserApi.defaults.adapter = async (config) => {
      expect(config.baseURL).toBe('/api-auth/v1/plugin-user')
      expect(config.url).toBe('/login-events')
      expect(config.params).toEqual(params)
      expect(config.headers.Authorization).toBe('Bearer campus-test-token')
      return { status: 200, statusText: 'OK', headers: {}, config, data: { code: 0, data: [], pagination: { total: 0 } } }
    }
    try { await listOrganizationLoginEvents(params) } finally { identityPluginUserApi.defaults.adapter = originalAdapter }
  })

  it('waits for the parent token before sending the first embedded request', async () => {
    const tokenModule = await import('../utils/token')
    vi.mocked(tokenModule.isInIframe).mockReturnValue(true)
    vi.mocked(tokenModule.requestParentTokenRefresh).mockResolvedValueOnce({ accessToken: 'parent-token' })

    const { default: api } = await import('../api/index')

    let callCount = 0
    const originalAdapter = api.defaults.adapter
    api.defaults.adapter = async (config: import('axios').InternalAxiosRequestConfig) => {
      callCount += 1
      expect(config.headers.Authorization).toBe('Bearer parent-token')

      return {
        status: 200,
        statusText: 'OK',
        data: { ok: true },
        headers: {},
        config,
      }
    }

    try {
      const response = await api.get('/plugin/verify-token')

      expect(response.data).toEqual({ ok: true })
      expect(callCount).toBe(1)
      expect(tokenModule.requestParentTokenRefresh).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem('campus-plugin-token')).toBe('parent-token')
    } finally {
      api.defaults.adapter = originalAdapter
    }
  })

  it('uploads campus scene ZIP files through the organization-scoped wrapper', async () => {
    localStorage.setItem('campus-plugin-token', 'campus-token')

    const { campusApi, importCampusSceneZip } = await import('../api/index')
    const originalAdapter = campusApi.defaults.adapter
    campusApi.defaults.adapter = async (config: import('axios').InternalAxiosRequestConfig) => {
      expect(config.baseURL).toBe('/api/v1/plugin-campus')
      expect(config.url).toBe('/users/import-scene-zip')
      expect(config.method).toBe('post')
      expect(config.headers.Authorization).toBe('Bearer campus-token')
      expect(config.data).toBeInstanceOf(FormData)

      const formData = config.data as FormData
      expect(formData.get('organization_id')).toBe('7')
      expect(formData.get('operation_scope')).toBe('batch')
      expect(formData.get('user_ids')).toBe('[11,12]')
      expect(formData.get('file')).toBeInstanceOf(File)

      return {
        status: 200,
        statusText: 'OK',
        data: { code: 0, data: { success_count: 2, failed_count: 0, results: [] } },
        headers: {},
        config,
      }
    }

    try {
      const file = new File(['zip'], 'scene.zip', { type: 'application/zip' })
      const response = await importCampusSceneZip({
        organization_id: 7,
        user_ids: [11, 12],
        file,
      })

      expect(response.data.data.success_count).toBe(2)
    } finally {
      campusApi.defaults.adapter = originalAdapter
    }
  })

  it('loads login audit records with the current organization scope', async () => {
    localStorage.setItem('campus-plugin-token', 'campus-token')

    const { getCampusUserLoginAudit, identityPluginUserApi } = await import('../api/index')
    const originalAdapter = identityPluginUserApi.defaults.adapter
    identityPluginUserApi.defaults.adapter = async (config: import('axios').InternalAxiosRequestConfig) => {
      expect(config.baseURL).toBe('/api-auth/v1/plugin-user')
      expect(config.url).toBe('/users/24/login-audit')
      expect(config.method).toBe('get')
      expect(config.headers.Authorization).toBe('Bearer campus-token')
      expect(config.params).toEqual({ organization_id: 7 })

      return {
        status: 200,
        statusText: 'OK',
        data: {
          code: 0,
          data: {
            stats: { legacyUserId: 24, loginCount: 2, failedLoginCount: 0 },
            recentEvents: [],
          },
        },
        headers: {},
        config,
      }
    }

    try {
      const response = await getCampusUserLoginAudit(24, 7)

      expect(response.data.data.stats?.loginCount).toBe(2)
    } finally {
      identityPluginUserApi.defaults.adapter = originalAdapter
    }
  })

  it('loads platform login audit records without an organization query for root', async () => {
    localStorage.setItem('campus-plugin-token', 'root-token')

    const { getCampusUserLoginAudit, identityPluginUserApi } = await import('../api/index')
    const originalAdapter = identityPluginUserApi.defaults.adapter
    identityPluginUserApi.defaults.adapter = async (config: import('axios').InternalAxiosRequestConfig) => {
      expect(config.url).toBe('/users/24/login-audit')
      expect(config.headers.Authorization).toBe('Bearer root-token')
      expect(config.params).toBeUndefined()

      return {
        status: 200,
        statusText: 'OK',
        data: { code: 0, data: { stats: null, recentEvents: [] } },
        headers: {},
        config,
      }
    }

    try {
      await getCampusUserLoginAudit(24, null)
    } finally {
      identityPluginUserApi.defaults.adapter = originalAdapter
    }
  })

  it('uploads campus resources through the organization-scoped wrapper', async () => {
    localStorage.setItem('campus-plugin-token', 'campus-token')

    const { campusApi, uploadCampusResource } = await import('../api/index')
    const originalAdapter = campusApi.defaults.adapter
    campusApi.defaults.adapter = async (config: import('axios').InternalAxiosRequestConfig) => {
      expect(config.baseURL).toBe('/api/v1/plugin-campus')
      expect(config.url).toBe('/users/upload-resource')
      expect(config.method).toBe('post')
      expect(config.headers.Authorization).toBe('Bearer campus-token')

      const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
      expect(body).toEqual({
        organization_id: 7,
        user_ids: [11, 12],
        filename: 'model.glb',
        key: 'polygen/d41d8cd98f00b204e9800998ecf8427e.glb',
        url: '/storage/store/polygen/d41d8cd98f00b204e9800998ecf8427e.glb',
        md5: 'd41d8cd98f00b204e9800998ecf8427e',
        size: 128,
        mime_type: 'model/gltf-binary',
        name: 'Campus Model',
        type: 'polygen',
        info: 'for class',
      })

      return {
        status: 200,
        statusText: 'OK',
        data: { code: 0, data: { success_count: 2, failed_count: 0, results: [] } },
        headers: {},
        config,
      }
    }

    try {
      const response = await uploadCampusResource({
        organization_id: 7,
        user_ids: [11, 12],
        file: {
          filename: 'model.glb',
          key: 'polygen/d41d8cd98f00b204e9800998ecf8427e.glb',
          url: '/storage/store/polygen/d41d8cd98f00b204e9800998ecf8427e.glb',
          md5: 'd41d8cd98f00b204e9800998ecf8427e',
          size: 128,
          mime_type: 'model/gltf-binary',
        },
        name: 'Campus Model',
        type: 'polygen',
        info: 'for class',
      })

      expect(response.data.data.success_count).toBe(2)
    } finally {
      campusApi.defaults.adapter = originalAdapter
    }
  })

  it.each([401, 409, 502, 503, 504])('does not resend campus passwords on %s', async status => {
    const { setToken, requestParentTokenRefresh } = await import('../utils/token')
    setToken('campus-actor')
    const { campusApi, updateCampusUserPassword } = await import('../api/index')
    const original = campusApi.defaults.adapter
    const keys: unknown[] = []
    campusApi.defaults.adapter = async config => {
      keys.push(config.headers.get('Idempotency-Key'))
      throw { config, response: { status } }
    }
    try {
      const payload = { organization_id: 7, user_ids: [2], password: 'fixture' }
      await expect(updateCampusUserPassword(payload)).rejects.toMatchObject({ response: { status } })
      expect(keys).toHaveLength(1)
      expect(keys[0]).toEqual(expect.any(String))
      expect(requestParentTokenRefresh).not.toHaveBeenCalled()
    } finally {
      campusApi.defaults.adapter = original
    }
  })
})
