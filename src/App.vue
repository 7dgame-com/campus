<template>
  <router-view v-if="isPublicRoute" />
  <template v-else>
    <div v-if="canRenderProtectedRoute" :inert="loading || !!failedRoute" :aria-busy="loading">
      <router-view :key="user?.id ?? user?.username" />
    </div>
    <div
      v-if="!canRenderProtectedRoute || loading || failedRoute"
      class="session-state"
      role="status"
      aria-live="polite"
    >
      <template v-if="!inIframe">
        <h1>{{ $t('pluginMeta.name') }}</h1>
        <p>{{ $t('pluginSession.fromHost') }}</p>
      </template>
      <template v-else-if="initTimedOut || failed || failedRoute">
        <p>
          {{
            $t(
              initTimedOut
                ? 'pluginSession.timeout'
                : failed
                  ? 'pluginSession.failed'
                  : 'pluginSession.pageFailed',
            )
          }}
        </p>
        <button type="button" @click="retry">{{ $t('pluginSession.retry') }}</button>
      </template>
      <p v-else-if="accessDenied && !loading">{{ $t('pluginSession.denied') }}</p>
      <template v-else>
        <div class="spinner" aria-hidden="true"></div>
        <p>{{ $t('pluginSession.connecting') }}</p>
      </template>
    </div>
  </template>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { isInIframe, getToken, setToken, removeAllTokens } from './utils/token'
import { usePluginMessageBridge } from './composables/usePluginMessageBridge'
import { useAuthSession } from './composables/useAuthSession'
import { usePageFailure } from './composables/usePageFailure'
import { notifyHostPluginUrlChanged } from './utils/hostEvents'
import { setThemeFromConfig } from './composables/useTheme'
import { usePermissions } from './composables/usePermissions'
import {
  clearHostPluginConfig,
  setHostPluginConfig,
  useHostPluginContext,
} from './composables/useHostPluginContext'

const route = useRoute()
const inIframe = isInIframe()
const hasToken = ref(false)
const { user, loading, loaded, failed, fetchSession, resetSession } = useAuthSession()
const { failedRoute, retryPage } = usePageFailure()
const isPublicRoute = computed(() => route.meta.public === true)
const { configLoaded } = useHostPluginContext()
const { can } = usePermissions()
const accessDenied = computed(() => {
  const permission = route.meta.requiresPermission
  return loaded.value && (!configLoaded.value || (!!permission && !can(permission)))
})
const canRenderProtectedRoute = computed(
  () => inIframe && hasToken.value && loaded.value && !!route.matched.length && !accessDenied.value,
)

function verify() {
  // useAuthSession owns the error state. A transient failure can be retried in place.
  void fetchSession(true).catch(() => undefined)
}

function applyToken(token: string) {
  if (!inIframe || (hasToken.value && getToken() === token && !failed.value)) return

  setToken(token)
  hasToken.value = true
  verify()
}

const { initTimedOut } = usePluginMessageBridge({
  onInit: ({ token, config }) => {
    if (!inIframe) return
    setHostPluginConfig(config)
    setThemeFromConfig(config)
    applyToken(token)
  },
  onConnected: () => {
    // Initial navigation may commit before the host accepts iframe events.
    if (route.matched.length && !route.meta.public) notifyHostPluginUrlChanged(route.fullPath)
  },
  onTokenUpdate: applyToken,
  onDestroy: () => {
    clearHostPluginConfig()
    removeAllTokens()
    resetSession()
    hasToken.value = false
  },
})

function retry() {
  if (initTimedOut.value) window.location.reload()
  else if (failed.value) verify()
  else retryPage()
}
</script>
