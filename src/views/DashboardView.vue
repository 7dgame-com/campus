<template>
  <div class="dashboard-view">
    <section class="summary-band">
      <div>
        <p class="eyebrow">{{ $t('dashboard.eyebrow') }}</p>
        <h2>{{ $t('dashboard.title') }}</h2>
        <p class="summary-copy">{{ $t('dashboard.description') }}</p>
      </div>
      <div class="role-panel">
        <span class="role-label">{{ $t('dashboard.currentRole') }}</span>
        <div class="role-tags">
          <el-tag v-for="role in user?.roles || []" :key="role" size="small">{{ role }}</el-tag>
          <el-tag v-if="!user?.roles?.length" size="small" type="info">-</el-tag>
        </div>
        <span class="role-hint">{{ roleHint }}</span>
      </div>
    </section>

    <section class="metric-grid" :aria-busy="organizationLoading || countLoading">
      <div v-for="item in metrics" :key="item.label" class="metric-card">
        <span class="metric-label">{{ item.label }}</span>
        <strong>{{ item.value }}</strong>
        <span class="metric-note">{{ item.note }}</span>
      </div>
    </section>
    <div v-if="summaryFailed" role="alert" class="summary-error">
      <span>{{ $t('dashboard.summaryFailed') }}</span>
      <button type="button" @click="retrySummary">{{ $t('pluginSession.retry') }}</button>
    </div>

    <section class="workflow">
      <div class="section-header">
        <h3>{{ $t('dashboard.workflowTitle') }}</h3>
      </div>
      <div class="workflow-grid">
        <button
          v-for="step in workflowSteps"
          :key="step.to"
          type="button"
          class="workflow-step"
          @click="$router.push(step.to)"
        >
          <span class="step-index">{{ step.index }}</span>
          <strong>{{ step.title }}</strong>
          <span>{{ step.description }}</span>
        </button>
      </div>
    </section>

    <section class="mapping-section">
      <div class="section-header">
        <h3>{{ $t('dashboard.mappingTitle') }}</h3>
      </div>
      <div class="mapping-grid">
        <div v-for="item in mappings" :key="item.platform" class="mapping-row">
          <span class="mapping-platform">{{ item.platform }}</span>
          <span class="mapping-arrow">-></span>
          <span class="mapping-campus">{{ item.campus }}</span>
          <span class="mapping-note">{{ item.note }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ElTag } from 'element-plus'
import 'element-plus/es/components/tag/style/css'
import { computed, onMounted, ref, watch } from 'vue'
import { listCampusManagedUsers } from '../api'
import { useCurrentOrganization } from '../composables/useCurrentOrganization'
import { useAuthSession } from '../composables/useAuthSession'
import { usePermissions } from '../composables/usePermissions'

const { user } = useAuthSession()
const { primaryRole, can } = usePermissions()
const {
  organizationId,
  organizationName,
  organizationTitle,
  error: organizationError,
  loading: organizationLoading,
  loadCurrentOrganization,
} = useCurrentOrganization()

const organizationValue = computed(() => organizationTitle.value || '-')
const userCount = ref<number>()
const countLoading = ref(false)
const countFailed = ref(false)
const retryRevision = ref(0)
const summaryFailed = computed(() => countFailed.value || Boolean(
  organizationError.value && organizationName.value && !organizationId.value,
))

const roleHint = computed(() => {
  switch (primaryRole.value) {
    case 'root':
      return '管理员视角，可维护当前组织内账号、资源、场景和教学入口。'
    case 'admin':
      return '组织管理员视角，可维护当前组织内账号和教学入口。'
    case 'manager':
      return '组织管理员视角，可维护当前组织内老师、学生账号和教学内容。'
    case 'user':
      return '学生账号不使用校园管理插件，请从课程工具入口进入学习内容。'
    default:
      return '请使用平台账号进入校园管理插件。'
  }
})

const metrics = computed(() => [
  ...(can('view-schools') ? [{ label: '当前组织', value: organizationValue.value, note: 'Organization' }] : []),
  ...(can('view-students') ? [{ label: '账号', value: userCount.value ?? (countLoading.value ? '…' : '—'), note: 'User' }] : []),
  { label: '工具入口', value: '已有插件', note: 'Plugin' },
])

const workflowSteps = computed(() => {
  if (primaryRole.value === 'root') {
    return [
      { index: '1', title: '确认组织', description: '查看当前插件绑定的组织。', to: '/schools' },
      { index: '2', title: '管理账号', description: '维护当前组织账号、资源和场景归属。', to: '/students' },
      { index: '3', title: '配置工具', description: '进入 system-admin 维护插件注册。', to: '/tools' },
    ]
  }

  if (primaryRole.value === 'admin') {
    return [
      { index: '1', title: '确认组织', description: '查看当前组织信息。', to: '/schools' },
      { index: '2', title: '维护账号', description: '管理当前组织老师和学生账号内容。', to: '/students' },
      { index: '3', title: '查看工具', description: '整理当前组织常用教学入口。', to: '/tools' },
    ]
  }

  if (primaryRole.value === 'manager') {
    return [
      { index: '1', title: '维护账号', description: '管理当前组织老师和学生账号内容。', to: '/students' },
      { index: '2', title: '进入工具', description: '打开当前组织使用的创作工具。', to: '/tools' },
    ]
  }

  return []
})

const mappings = [
  { platform: 'Organization', campus: '当前组织', note: '校园管理插件只管理当前组织内数据' },
  { platform: 'User', campus: '学生/老师', note: '账号必须属于当前组织才会出现在本插件' },
  { platform: 'Resource / Verse', campus: '资源/场景', note: '批量操作只作用于当前组织账号名下内容' },
  { platform: 'Plugin', campus: '教学工具', note: '由 system-admin 维护注册、启停和入口' },
]

function retrySummary() {
  if (!summaryFailed.value || countLoading.value || organizationLoading.value) return
  if (!organizationId.value) void loadCurrentOrganization(true)
  else retryRevision.value++
}

// Subscribe before the first lookup: the host can replace the organization
// while that lookup or the first page of accounts is still pending.
watch(
  [organizationId, () => user.value?.id, () => can('view-students'), retryRevision],
  async ([id, userId, allowed], _, onCleanup) => {
    userCount.value = undefined
    countFailed.value = false
    countLoading.value = false
    if (!id || !userId || !allowed) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    countLoading.value = true
    try {
      const { data } = await listCampusManagedUsers(
        { page: 1, pageSize: 1, organization_id: id },
        controller.signal,
      )
      if (controller.signal.aborted) return
      // A page of size one cannot establish the total by its row count.
      const total = data?.pagination?.total ?? data?._meta?.totalCount
      if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0)
        countFailed.value = true
      else userCount.value = total
    } catch {
      if (!controller.signal.aborted) countFailed.value = true
    } finally {
      if (!controller.signal.aborted) countLoading.value = false
    }
  },
  { immediate: true },
)

onMounted(() => { void loadCurrentOrganization() })
</script>

<style scoped>
.dashboard-view {
  display: grid;
  gap: var(--spacing-lg);
}

.summary-band {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: var(--spacing-lg);
  padding: var(--spacing-lg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
}

.eyebrow {
  color: var(--primary-color);
  font-weight: var(--font-weight-bold);
  margin-bottom: var(--spacing-sm);
}

.summary-band h2 {
  margin: 0 0 var(--spacing-sm);
  font-size: 24px;
}

.summary-copy,
.role-hint,
.metric-note,
.workflow-step span,
.mapping-note {
  color: var(--text-secondary);
  line-height: 1.7;
}

.role-panel {
  border-left: 1px solid var(--border-color);
  padding-left: var(--spacing-lg);
  display: grid;
  align-content: center;
  gap: var(--spacing-sm);
}

.role-label,
.metric-label {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}

.role-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-xs);
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  gap: var(--spacing-md);
}

.metric-card {
  display: grid;
  gap: var(--spacing-xs);
  padding: var(--spacing-md);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
}

.metric-card strong {
  font-size: 26px;
  overflow-wrap: anywhere;
}

.summary-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--spacing-sm);
  color: var(--text-secondary);
}

.summary-error button {
  min-height: 34px;
  padding: 4px 14px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  background: var(--bg-card);
  cursor: pointer;
}

.summary-error button:hover {
  border-color: var(--primary-color);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--spacing-md);
}

.section-header h3 {
  margin: 0;
  font-size: var(--font-size-xl);
}

.workflow,
.mapping-section {
  padding: var(--spacing-lg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
}

.workflow-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  gap: var(--spacing-md);
}

.workflow-step {
  min-height: 132px;
  text-align: left;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  padding: var(--spacing-md);
  display: grid;
  gap: var(--spacing-sm);
  cursor: pointer;
  color: var(--text-primary);
}

.workflow-step:hover {
  border-color: var(--primary-color);
}

.step-index {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--primary-light);
  color: var(--primary-color);
  font-weight: var(--font-weight-bold);
}

.mapping-grid {
  display: grid;
  gap: var(--spacing-sm);
}

.mapping-row {
  display: grid;
  grid-template-columns: 160px 40px 160px minmax(0, 1fr);
  gap: var(--spacing-md);
  align-items: center;
  padding: 12px var(--spacing-md);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
}

.mapping-platform,
.mapping-campus {
  font-weight: var(--font-weight-bold);
}

.mapping-arrow {
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .summary-band,
  .metric-grid,
  .workflow-grid {
    grid-template-columns: 1fr;
  }

  .role-panel {
    border-left: 0;
    border-top: 1px solid var(--border-color);
    padding-left: 0;
    padding-top: var(--spacing-md);
  }

  .mapping-row {
    grid-template-columns: 1fr;
    gap: var(--spacing-xs);
  }
}
</style>
