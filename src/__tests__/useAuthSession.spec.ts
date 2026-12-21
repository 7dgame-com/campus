import { beforeEach, describe, expect, it, vi } from 'vitest'

const verifyCurrentToken = vi.fn()

vi.mock('../api/index', () => ({
  verifyCurrentToken,
}))

describe('useAuthSession', () => {
  beforeEach(() => {
    vi.resetModules()
    verifyCurrentToken.mockReset()
  })

  it('marks any authenticated user as loaded after verify-token succeeds', async () => {
    verifyCurrentToken.mockResolvedValue({
      data: {
        data: {
          id: 3,
          username: 'demo-user',
          roles: ['user'],
          organizations: [{ id: 7, title: '第一实验学校', name: 'school-first-lab' }],
        },
      },
    })

    const { useAuthSession } = await import('../composables/useAuthSession')
    const session = useAuthSession()

    await session.fetchSession(true)

    expect(session.user.value).toEqual({
      id: 3,
      username: 'demo-user',
      nickname: undefined,
      roles: ['user'],
      organizations: [{ id: 7, title: '第一实验学校', name: 'school-first-lab' }],
    })
    expect(session.loaded.value).toBe(true)
    expect(session.isAuthenticated.value).toBe(true)
  })

  it('discards a late privileged response after the current verification failed', async () => {
    let resolve!: (value: unknown) => void
    verifyCurrentToken.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    verifyCurrentToken.mockRejectedValueOnce(new Error('unavailable'))
    const { useAuthSession } = await import('../composables/useAuthSession')
    const session = useAuthSession()
    const stale = session.fetchSession(true)
    await expect(session.fetchSession(true)).rejects.toThrow('unavailable')
    resolve({ data: { data: { id: 7, roles: ['root'] } } })
    await stale
    expect(session.user.value).toBeNull()
    expect(session.loaded.value).toBe(false)
  })
})
