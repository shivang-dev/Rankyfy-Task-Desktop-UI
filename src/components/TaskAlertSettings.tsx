import { useEffect, useMemo, useState } from "react";

import { getTaskAlerts, saveTaskAlerts, type TaskAlertChange, type TaskAlertSettings as Rules } from "../lib/task-alerts";
import { Group, Row } from "./SettingsRows";
import { Switch, useToast } from "./ui";

const HOURS = [1, 2, 4, 8, 9, 18, 27, 45];
const DUE_DAYS = [0, 1, 2, 3, 5, 7];
const EVENTS = [
  { key: "on_created", label: "New task", hint: "A task is created" },
  { key: "on_due", label: "Due soon", hint: "A task is about to reach its due date" },
  { key: "on_overdue", label: "Overdue", hint: "A task passes its due date without being finished" },
  { key: "on_review", label: "Waiting for review", hint: "A task is moved to review" },
] as const;

function hoursLabel(hours: number) {
  if (hours % 9 === 0) return hours === 9 ? "1 working day" : `${hours / 9} working days`;
  return hours === 1 ? "1 working hour" : `${hours} working hours`;
}

function dueLabel(days: number) {
  if (days === 0) return "On the day";
  return days === 1 ? "1 day before" : `${days} days before`;
}

const withCurrent = (options: number[], current: number) => (options.includes(current) ? options : [...options, current].sort((a, b) => a - b));

function Select({ label, value, options, disabled, onChange }: { label: string; value: string; options: Array<[string, string]>; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-[200px] rounded-lg border border-line-strong bg-surface px-2 text-[13.5px] text-ink-900 disabled:opacity-50"
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** The Root User's rules for task alerts. They hold for the whole workspace, not this computer. */
export function TaskAlertSettings() {
  const toast = useToast();
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setError("");
    getTaskAlerts()
      .then((r) => alive && setRules(r))
      .catch((err) => alive && setError(err instanceof Error ? err.message : "The task alert settings could not load."));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const zones = useMemo(() => {
    // Newer than the types this project builds with, and missing on older systems.
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] };
    const all = intl.supportedValuesOf?.("timeZone") ?? [];
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return [...new Set(["UTC", here, ...(rules ? [rules.timezone] : []), ...all])].filter(Boolean).sort();
  }, [rules]);

  if (error) {
    return (
      <div className="flex items-center gap-4 py-2 text-[13.5px] text-ink-700">
        <p className="flex-1">{error}</p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="h-8 shrink-0 rounded-lg border border-line-strong px-3 text-[13.5px] font-medium text-ink-800 transition-colors hover:bg-ink-50">
          Try again
        </button>
      </div>
    );
  }
  if (!rules) return <p className="py-2 text-[13.5px] text-ink-500">Loading</p>;

  const save = async (change: TaskAlertChange) => {
    setSaving(true);
    try {
      setRules(await saveTaskAlerts(change));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save. Nothing was changed");
    } finally {
      setSaving(false);
    }
  };
  const off = saving || !rules.is_enabled;
  const nobody = rules.notify_roles.every((r) => !r.is_on || r.member_count === 0);

  const roles = (field: "notify_roles" | "escalate_to") =>
    rules[field].map((role) => (
      <Row
        key={role.key}
        title={role.name}
        hint={field === "escalate_to" && role.key === "root_user" ? "You" : role.member_count === 0 ? "Nobody has this role yet" : role.member_count === 1 ? "1 person" : `${role.member_count} people`}
      >
        <Switch
          label={role.name}
          checked={role.is_on}
          disabled={off}
          onChange={(on) => void save({ [field]: rules[field].filter((r) => (r.key === role.key ? on : r.is_on)).map((r) => r.key) })}
        />
      </Row>
    ));

  return (
    <div aria-busy={saving}>
      <p className="text-[13px] leading-[18px] text-ink-500">
        Managers get a message about tasks they can see. If none of them opens it in time, it goes up to the people you choose. Only you can change this, and it applies to the whole workspace.
      </p>
      <Row title="Task alerts" hint={!rules.is_running ? "Switched off on the server, so nothing is sent" : rules.is_enabled ? "On" : "Off, nothing is sent"}>
        <Switch label="Task alerts" checked={rules.is_enabled} disabled={saving} onChange={(v) => void save({ is_enabled: v })} />
      </Row>

      <Group title="Who is told first">
        {rules.is_enabled && nobody && (
          <p className="py-2 text-[13px] leading-[18px] text-ink-700">Nobody will be told yet. Give someone one of these roles under Roles & Permissions in the agency web app</p>
        )}
        {roles("notify_roles")}
      </Group>

      <Group title="What they are told about">
        {EVENTS.map(({ key, label, hint }) => (
          <Row key={key} title={label} hint={hint}>
            <div className="flex items-center gap-3">
              {key === "on_due" && rules.on_due && (
                <Select
                  label="How long before the due date"
                  value={String(rules.due_days)}
                  options={withCurrent(DUE_DAYS, rules.due_days).map((d) => [String(d), dueLabel(d)])}
                  disabled={off}
                  onChange={(v) => void save({ due_days: Number(v) })}
                />
              )}
              <Switch label={label} checked={rules[key]} disabled={off} onChange={(v) => void save({ [key]: v })} />
            </div>
          </Row>
        ))}
      </Group>

      <Group title="If nobody opens it">
        {roles("escalate_to")}
        <Row title="Wait for" hint="Counted Monday to Friday, 9:00 to 18:00">
          <Select
            label="How long to wait"
            value={String(rules.escalate_after_hours)}
            options={withCurrent(HOURS, rules.escalate_after_hours).map((h) => [String(h), hoursLabel(h)])}
            disabled={off}
            onChange={(v) => void save({ escalate_after_hours: Number(v) })}
          />
        </Row>
        <Row title="Time zone" hint="Used for working hours and due dates">
          <Select label="Time zone" value={rules.timezone} options={zones.map((z) => [z, z.replace(/_/g, " ")])} disabled={off} onChange={(timezone) => void save({ timezone })} />
        </Row>
      </Group>
    </div>
  );
}
