// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureMainUploadedFile } from '../services/mainFileUpload'

const mocks = vi.hoisted(() => ({
  headObject: vi.fn(),
  uploadFile: vi.fn(),
  processModel: vi.fn(),
}))

vi.mock('cos-js-sdk-v5', () => ({
  default: class {
    headObject = mocks.headObject
    uploadFile = mocks.uploadFile
    getObjectUrl = () => 'https://media.example/file'
  },
}))
vi.mock('../api', () => ({ mainApi: { get: async () => ({ data: {} }) } }))
vi.mock('../utils/modelProcessor', () => ({ processModel: mocks.processModel }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:campus'
    static revokeObjectURL = () => {}
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Campus upload metadata', () => {
  it('reads picture dimensions when the browser leaves its MIME type empty', async () => {
    vi.stubGlobal('Image', class {
      width = 640
      height = 480
      onload?: () => void
      set src(_url: string) {
        queueMicrotask(() => this.onload?.())
      }
    })

    const uploaded = await ensureMainUploadedFile(new File(['bytes'], 'picture.png'), {
      directory: 'picture',
    })

    expect(uploaded.info).toBe(JSON.stringify({ size: { x: 640, y: 480 } }))
  })

  it.each([
    ['video', 'movie.mp4', { size: { x: 1280, y: 720 }, length: 3.5 }],
    ['audio', 'sound.wav', { size: { x: 800, y: 800 }, length: 3.5 }],
  ])('reads %s metadata with the generic browser MIME type', async (directory, filename, info) => {
    vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLMediaElement) {
      queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
    })
    vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(3.5)
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1280)
    vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(720)

    const uploaded = await ensureMainUploadedFile(
      new File(['bytes'], filename, { type: 'application/octet-stream' }),
      { directory },
    )

    expect(uploaded.info).toBe(JSON.stringify(info))
  })

  it('preserves computed GLB metadata when the optional screenshot cannot upload', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.headObject.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('missing'))
    mocks.uploadFile.mockRejectedValueOnce(new Error('thumbnail storage failed'))
    const info = JSON.stringify({ size: { x: 2, y: 3, z: 4 }, center: { x: 0, y: 0, z: 0 } })
    mocks.processModel.mockResolvedValue({ info, image: new File(['thumbnail'], 'model.png') })

    const uploaded = await ensureMainUploadedFile(new File(['bytes'], 'model.glb'), {
      directory: 'polygen',
    })

    expect(mocks.uploadFile).toHaveBeenCalledOnce()
    expect(uploaded.info).toBe(info)
    expect(uploaded.image).toBeUndefined()
  })
})
