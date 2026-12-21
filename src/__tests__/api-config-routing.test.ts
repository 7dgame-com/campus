import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('plugin-template auth-session routing semantics', () => {
  it('keeps verify-token on the main backend without exporting a plugin api-config client', async () => {
    const source = readFileSync(resolve(process.cwd(), 'src/api/index.ts'), 'utf8')
    const mod = await import('../api/index')
    const mainGet = vi.spyOn(mod.mainApi, 'get').mockResolvedValue({ data: { code: 0 } } as never)

    expect(source).not.toContain('/api-config/api/v1/plugin')
    expect('pluginApi' in mod).toBe(false)

    await mod.verifyCurrentToken()

    expect(mainGet).toHaveBeenCalledWith('/plugin/verify-token')
  })

  it('vite dev proxy no longer exposes /api-config', () => {
    const viteConfig = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8')

    expect(viteConfig).not.toContain("'/api-config'")
    expect(viteConfig).not.toContain('path.replace(/^\\/api-config/, \'\')')
    expect(viteConfig).toContain("'/api/'")
  })

  it('nginx template and docker runtime remove api-config placeholders', () => {
    const nginxTemplate = readFileSync(resolve(process.cwd(), 'nginx.conf.template'), 'utf8')
    const entrypoint = readFileSync(resolve(process.cwd(), 'docker-entrypoint.sh'), 'utf8')

    expect(nginxTemplate).not.toContain('# __CONFIG_LOCATIONS__')
    expect(entrypoint).not.toContain('generate_lb_config "APP_CONFIG" "/api-config/" "config"')
    expect(entrypoint).not.toContain('APP_CONFIG_${i}_URL')
  })

  it('docker runtime wires /api-auth to APP_AUTH upstreams', () => {
    const entrypoint = readFileSync(resolve(process.cwd(), 'docker-entrypoint.sh'), 'utf8')

    expect(entrypoint).toContain('generate_lb_config "APP_AUTH" "/api-auth/" "auth"')
    expect(entrypoint).toContain('${ENV_PREFIX}_${i}_URL')
    expect(entrypoint).toContain('${API_LOCATIONS}${AUTH_LOCATIONS}')
  })

  it('removes the runtime topology debug file from Production images', () => {
    const entrypoint = readFileSync(resolve(process.cwd(), 'docker-entrypoint.sh'), 'utf8')
    const nginxTemplate = readFileSync(resolve(process.cwd(), 'nginx.conf.template'), 'utf8')

    expect(entrypoint).not.toContain('DEBUG_LIST=')
    expect(entrypoint).toContain('rm -f /usr/share/nginx/html/debug-env.json')
    expect(nginxTemplate).toMatch(/location = \/debug-env \{[\s\S]*?return 404;/)
    expect(nginxTemplate).toMatch(/location = \/debug-env\.json \{[\s\S]*?return 404;/)
    expect(nginxTemplate).toMatch(/location = \/api-diagnostics \{[\s\S]*?return 404;/)
    expect(nginxTemplate).toMatch(/location = \/api-diagnostics\/ \{[\s\S]*?return 404;/)
  })

  it('excludes identity writes from both upstream retries and 5xx failover', () => {
    const config = readFileSync(resolve(process.cwd(), 'nginx.conf.template'), 'utf8')
    const entrypoint = readFileSync(resolve(process.cwd(), 'docker-entrypoint.sh'), 'utf8')
    expect(config).toContain('Idempotency-Key')
    expect(config).toContain('map "$request_method:$uri" $allow_identity_failover')
    expect(config).toContain('plugin-campus/users/password')
    expect(entrypoint).toContain('proxy_next_upstream off;')
    expect(entrypoint).toMatch(/if \(\\\$allow_identity_failover\) \{\s+error_page 502 503 504/)
  })
})
