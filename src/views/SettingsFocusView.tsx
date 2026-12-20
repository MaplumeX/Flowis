import { useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronRight, Plus, X } from "lucide-react";
import {
  SegmentedControl,
  SettingSwitch,
  SettingsErrorBanner,
  SettingsLoadingSkeleton,
} from "../components/SettingsControls";
import { useBackgroundReminderStatus } from "../hooks/useBackgroundReminderStatus";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import {
  DEFAULT_GRACE_SEC,
  DEFAULT_QUICK_DURATIONS_MIN,
  MAX_ACTIVE_INTERRUPT_REASONS,
  MAX_DURATION_MIN,
  MAX_GRACE_SEC,
  MAX_QUICK_DURATIONS,
  MIN_DURATION_MIN,
  isDefaultQuickDurations,
  normalizeQuickDurations,
  type AppSettings,
  type CueMode,
  type InterruptReason,
} from "../types/focus";

interface SettingsFocusViewProps {
  bridge: FocusBridge;
  settings: AppSettings;
  isDesktop?: boolean;
  interruptReasons?: InterruptReason[];
  loading?: boolean;
  error?: string | null;
  onSave: (next: AppSettings) => Promise<void>;
  onOpenInterruptReasons?: () => void;
  onReload?: () => Promise<void>;
}

const CUE_OPTIONS: { value: CueMode; label: string }[] = [
  { value: "sound_vibrate", label: "声音 + 震动" },
  { value: "vibrate", label: "仅震动" },
  { value: "silent", label: "静音" },
];

// Keep synced cue_mode wire values identical across Android, desktop, and sync server.
// See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
const DESKTOP_CUE_OPTIONS: { value: CueMode; label: string }[] = [
  { value: "sound_vibrate", label: "声音 + 通知" },
  { value: "vibrate", label: "仅通知" },
  { value: "silent", label: "静音" },
];

export function SettingsFocusView({
  bridge,
  settings,
  isDesktop = false,
  interruptReasons = [],
  loading = false,
  error = null,
  onSave,
  onOpenInterruptReasons,
  onReload,
}: SettingsFocusViewProps) {
  const [saving, setSaving] = useState(false);
  const [graceDraft, setGraceDraft] = useState(() => String(settings.graceSec));
  const [graceError, setGraceError] = useState<string | null>(null);
  const [quickDraft, setQuickDraft] = useState("");
  const [quickError, setQuickError] = useState<string | null>(null);
  const { status: reminderStatus, refresh: refreshReminderStatus } =
    useBackgroundReminderStatus(bridge);

  const graceInputId = useId();
  const graceHintId = useId();
  const graceErrorId = useId();
  const quickInputId = useId();
  const quickHintId = useId();
  const quickErrorId = useId();

  const quickDurations = normalizeQuickDurations(settings.quickDurationsMin);
  const isQuickDefault = isDefaultQuickDurations(quickDurations);
  const isQuickFull = quickDurations.length >= MAX_QUICK_DURATIONS;
  const isQuickAtMin = quickDurations.length <= 1;
  const activeReasonCount = interruptReasons.filter(
    (r) => r.archivedAtMs === null
  ).length;

  const latestSettingsRef = useRef(settings);
  const graceDraftRef = useRef(graceDraft);
  const onSaveRef = useRef(onSave);

  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const synced = String(settings.graceSec);
    setGraceDraft(synced);
    graceDraftRef.current = synced;
    setGraceError(null);
  }, [settings.graceSec]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  // Flush any pending valid numeric grace edit if the screen pops via Android Back before blur.
  useEffect(() => {
    return () => {
      const trimmed = graceDraftRef.current.trim();
      if (!trimmed) return;
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isNaN(parsed)) return;
      const clamped = Math.max(0, Math.min(MAX_GRACE_SEC, parsed));
      if (clamped !== latestSettingsRef.current.graceSec) {
        const next = { ...latestSettingsRef.current, graceSec: clamped };
        latestSettingsRef.current = next;
        void onSaveRef.current(next);
      }
    };
  }, []);

  const updateField = async <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => {
    if (latestSettingsRef.current[key] === value) return;
    const next = { ...latestSettingsRef.current, [key]: value };
    latestSettingsRef.current = next;
    hapticTap(bridge);
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
    }
  };

  const handleGraceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    setGraceDraft(digits);
    graceDraftRef.current = digits;
    if (digits !== "" && Number.parseInt(digits, 10) > MAX_GRACE_SEC) {
      setGraceError(`最多支持 ${MAX_GRACE_SEC} 秒，确认后将自动调整`);
    } else if (graceError) {
      setGraceError(null);
    }
  };

  const commitGrace = (raw?: string) => {
    const trimmed = (raw ?? graceDraftRef.current).trim();
    if (!trimmed) {
      const restored = String(latestSettingsRef.current.graceSec);
      setGraceDraft(restored);
      graceDraftRef.current = restored;
      setGraceError(null);
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) {
      const restored = String(latestSettingsRef.current.graceSec);
      setGraceDraft(restored);
      graceDraftRef.current = restored;
      setGraceError(null);
      return;
    }
    const clamped = Math.max(0, Math.min(MAX_GRACE_SEC, parsed));
    const normalizedText = String(clamped);
    setGraceDraft(normalizedText);
    graceDraftRef.current = normalizedText;
    setGraceError(null);
    void updateField("graceSec", clamped);
  };

  const handleQuickDraftChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    setQuickDraft(digits);
    if (quickError) {
      setQuickError(null);
    }
  };

  const handleAddQuickDuration = () => {
    if (saving) return;
    if (isQuickFull) {
      setQuickError(`最多保留 ${MAX_QUICK_DURATIONS} 个快捷时长，请先移除一个`);
      return;
    }
    const trimmed = quickDraft.trim();
    if (!trimmed) return;
    const parsed = Number.parseInt(trimmed, 10);
    if (
      Number.isNaN(parsed) ||
      parsed < MIN_DURATION_MIN ||
      parsed > MAX_DURATION_MIN
    ) {
      setQuickError(`请输入 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 之间的分钟数`);
      return;
    }
    const current = normalizeQuickDurations(
      latestSettingsRef.current.quickDurationsMin
    );
    if (current.includes(parsed)) {
      setQuickError(`已存在 ${parsed} 分钟`);
      return;
    }
    const next = normalizeQuickDurations([...current, parsed]);
    setQuickDraft("");
    setQuickError(null);
    void updateField("quickDurationsMin", next);
  };

  const handleRemoveQuickDuration = (targetMin: number) => {
    if (saving) return;
    const current = normalizeQuickDurations(
      latestSettingsRef.current.quickDurationsMin
    );
    if (current.length <= 1) return;
    const next = normalizeQuickDurations(
      current.filter((item) => item !== targetMin)
    );
    setQuickError(null);
    void updateField("quickDurationsMin", next);
  };

  const handleResetQuickDurations = () => {
    if (saving || isQuickDefault) return;
    setQuickDraft("");
    setQuickError(null);
    void updateField("quickDurationsMin", [...DEFAULT_QUICK_DURATIONS_MIN]);
  };

  if (loading) {
    return <SettingsLoadingSkeleton label="加载计时与心流设置" cards={2} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
      {error && <SettingsErrorBanner error={error} onReload={onReload} />}

      {/* Card 1: Timer Rules */}
      <section aria-label="计时规则">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          计时规则
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          <div className="p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor={graceInputId}
                  className="block text-sm font-medium text-text"
                >
                  到点缓冲窗口
                </label>
                <p id={graceHintId} className="mt-1 text-xs text-text-muted">
                  归零后此窗口内结束记为按时完成，0 为直接进入心流
                </p>
              </div>
              <div
                className={`flex h-11 w-[104px] shrink-0 items-center rounded-md border bg-surface px-3 transition-colors duration-150 md:h-9 md:rounded-[8px] ${
                  graceError
                    ? "border-danger-border"
                    : "border-border-strong focus-within:border-text"
                }`}
                style={{ boxShadow: "var(--shadow-inset)" }}
              >
                <input
                  id={graceInputId}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="到点缓冲窗口（秒）"
                  aria-describedby={
                    graceError ? `${graceHintId} ${graceErrorId}` : graceHintId
                  }
                  aria-invalid={graceError ? "true" : "false"}
                  value={graceDraft}
                  placeholder={String(DEFAULT_GRACE_SEC)}
                  maxLength={5}
                  onChange={handleGraceChange}
                  onBlur={() => commitGrace()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitGrace();
                      e.currentTarget.blur();
                    }
                  }}
                  className="tabular-digits w-full min-w-0 bg-transparent text-right text-sm font-semibold text-text placeholder:font-normal placeholder:text-text-muted"
                />
                <span
                  aria-hidden="true"
                  className="ml-1.5 shrink-0 select-none text-xs font-medium text-text-muted"
                >
                  秒
                </span>
              </div>
            </div>
            {graceError && (
              <p
                id={graceErrorId}
                role="alert"
                className="mt-2 text-xs font-medium text-danger-fg"
              >
                {graceError}
              </p>
            )}
          </div>

          <div className="p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor={quickInputId}
                  className="block text-sm font-medium text-text"
                >
                  快捷时长
                </label>
                <p id={quickHintId} className="mt-1 text-xs text-text-muted">
                  1–{MAX_QUICK_DURATIONS} 个，{MIN_DURATION_MIN}–{MAX_DURATION_MIN} 分钟
                </p>
              </div>
              {!isQuickDefault && (
                <motion.button
                  type="button"
                  whileTap={SNAPPY_TAP}
                  disabled={saving}
                  onClick={handleResetQuickDurations}
                  className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text disabled:opacity-50 md:min-h-[30px] md:rounded-[6px]"
                >
                  恢复默认
                </motion.button>
              )}
            </div>

            <div
              className="mt-3 flex flex-wrap gap-2"
              role="list"
              aria-label="已配置的快捷时长"
            >
              {quickDurations.map((minutes) => (
                <span
                  key={minutes}
                  role="listitem"
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-full bg-surface-sunken pl-3.5 text-xs font-semibold text-text md:min-h-[30px] md:rounded-[6px] md:pl-2.5 ${
                    isQuickAtMin ? "pr-3.5 md:pr-2.5" : "pr-1"
                  }`}
                >
                  <span className="tabular-digits">{minutes}m</span>
                  {!isQuickAtMin && (
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`移除 ${minutes} 分钟`}
                      onClick={() => handleRemoveQuickDuration(minutes)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-border hover:text-text disabled:opacity-50 md:h-5 md:w-5 md:rounded-[4px]"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  )}
                </span>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div
                className={`flex h-11 w-[124px] shrink-0 items-center rounded-md border bg-surface px-3 transition-colors duration-150 md:h-9 md:rounded-[8px] ${
                  quickError
                    ? "border-danger-border"
                    : "border-border-strong focus-within:border-text"
                } ${isQuickFull ? "opacity-60" : ""}`}
                style={{ boxShadow: "var(--shadow-inset)" }}
              >
                <input
                  id={quickInputId}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="新增快捷时长（分钟）"
                  aria-describedby={
                    quickError ? `${quickHintId} ${quickErrorId}` : quickHintId
                  }
                  aria-invalid={quickError ? "true" : "false"}
                  value={quickDraft}
                  placeholder="如 20"
                  maxLength={3}
                  disabled={saving || isQuickFull}
                  onChange={handleQuickDraftChange}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddQuickDuration();
                    }
                  }}
                  className="tabular-digits w-full min-w-0 bg-transparent text-right text-sm font-semibold text-text placeholder:font-normal placeholder:text-text-muted disabled:cursor-not-allowed"
                />
                <span
                  aria-hidden="true"
                  className="ml-1.5 shrink-0 select-none text-xs font-medium text-text-muted"
                >
                  分
                </span>
              </div>
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                disabled={saving || isQuickFull || !quickDraft.trim()}
                onClick={handleAddQuickDuration}
                className={
                  saving || isQuickFull || !quickDraft.trim()
                    ? "inline-flex h-11 shrink-0 cursor-not-allowed items-center gap-1 rounded-full bg-surface-sunken px-4 text-xs font-semibold text-text-muted md:h-9 md:rounded-[8px] md:px-3.5"
                    : "inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-accent px-4 text-xs font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 md:h-9 md:rounded-[8px] md:px-3.5"
                }
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                添加
              </motion.button>
              {isQuickFull && (
                <span className="text-xs text-text-muted">
                  已达上限（{MAX_QUICK_DURATIONS} 个）
                </span>
              )}
              {isQuickAtMin && (
                <span className="text-xs text-text-muted">至少保留 1 个</span>
              )}
            </div>

            {quickError && (
              <p
                id={quickErrorId}
                role="alert"
                className="mt-2 text-xs font-medium text-danger-fg"
              >
                {quickError}
              </p>
            )}
          </div>

          {onOpenInterruptReasons && (
            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                onOpenInterruptReasons();
              }}
              className="flex min-h-[60px] w-full items-center justify-between gap-4 p-4 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">提前结束原因</p>
                <p className="mt-0.5 text-xs text-text-muted">
                  管理早退弹窗的可选原因（最多 {MAX_ACTIVE_INTERRUPT_REASONS} 个）
                </p>
              </div>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="tabular-digits text-xs font-medium text-text-muted">
                  {activeReasonCount > 0 ? `${activeReasonCount} 个` : "暂无"}
                </span>
                <ChevronRight
                  className="h-4 w-4 text-text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Card 2: Cues & Focus Mode */}
      <section aria-label="提醒与沉浸">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          提醒与沉浸
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          <div className="p-4">
            <fieldset className="border-0 p-0">
              <legend className="text-sm font-medium text-text">
                到点轻提醒方式
              </legend>
              <SegmentedControl
                groupId="cue"
                options={isDesktop ? DESKTOP_CUE_OPTIONS : CUE_OPTIONS}
                value={settings.cueMode}
                disabled={saving}
                columnsClass="grid-cols-3"
                onChange={(val) => void updateField("cueMode", val)}
              />
            </fieldset>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">专注模式</p>
              <p className="mt-0.5 text-xs text-text-muted">
                开始专注时自动进入沉浸全屏
              </p>
            </div>
            <SettingSwitch
              checked={settings.focusModeEnabled}
              label="专注模式"
              disabled={saving}
              onToggle={() =>
                void updateField("focusModeEnabled", !settings.focusModeEnabled)
              }
            />
          </div>

          {!isDesktop && (
            <div className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">联动系统免打扰</p>
                <p className="mt-0.5 text-xs text-text-muted">
                  {reminderStatus?.supported
                    ? reminderStatus.dndGranted
                      ? settings.focusModeEnabled
                        ? "专注模式期间自动启用系统优先免打扰，结束后精准还原原状态。"
                        : "开启上方「专注模式」后生效，结束专注时自动还原原免打扰状态。"
                      : "授予免打扰访问权限后，专注模式可自动屏蔽外界通知横幅并保留闹钟与紧急来电。"
                    : "系统免打扰仅在 Android 端可用，当前设备将使用纯沉浸全屏。"}
                </p>
              </div>
              {reminderStatus?.supported ? (
                reminderStatus.dndGranted ? (
                  <SettingSwitch
                    checked={settings.focusModeDnd}
                    label="联动系统免打扰"
                    disabled={saving}
                    onToggle={() =>
                      void updateField("focusModeDnd", !settings.focusModeDnd)
                    }
                  />
                ) : (
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      void bridge
                        .openDndSettings()
                        .then(() => refreshReminderStatus());
                    }}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
                  >
                    去授权
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </motion.button>
                )
              ) : (
                <span className="shrink-0 text-xs font-medium text-text-muted">
                  仅 Android
                </span>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
