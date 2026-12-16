import { useEffect, useState } from "react";
import { Minus, Plus, X } from "lucide-react";

import { MOD, ZOOM_STEPS, useSettings } from "../lib/settings";
import { canSpeak, playSound, shake, speak } from "../lib/sound";
import { Group, Row } from "./SettingsRows";
import { TaskAlertSettings } from "./TaskAlertSettings";
import { IconButton, Kbd, Modal, Segmented, Switch } from "./ui";

export function SettingsDialog({ isOwner, onClose }: { isOwner: boolean; onClose: () => void }) {
  const { settings, set, zoomBy, reset } = useSettings();
  const [tab, setTab] = useState<"computer" | "alerts">("computer");
  const [hasVoice, setHasVoice] = useState(false);
  useEffect(() => void canSpeak().then(setHasVoice), []);
  const percent = Math.round(settings.zoom * 100);

  return (
    <Modal label="Settings" onClose={onClose} className="max-w-[520px]">
      <div className="flex h-14 items-center gap-2 border-b border-line pl-5 pr-3">
        <h2 className="flex-1 text-[15px] font-medium">Settings</h2>
        <IconButton label="Close" shortcut="Esc" onClick={onClose}>
          <X className="size-4" strokeWidth={1.75} />
        </IconButton>
      </div>

      {isOwner && (
        <div className="border-b border-line px-5 py-2.5">
          <Segmented
            label="Settings for"
            value={tab}
            onChange={setTab}
            options={[
              { value: "computer", label: "This computer" },
              { value: "alerts", label: "Task alerts" },
            ]}
          />
        </div>
      )}

      <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
        {tab === "alerts" ? (
          <TaskAlertSettings />
        ) : (
          <>
        <Group title="Appearance">
          <Row title="Theme" hint="System follows your computer's light or dark setting">
            <Segmented
              label="Theme"
              value={settings.theme}
              onChange={(v) => set("theme", v)}
              options={[
                { value: "system", label: "System" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
            />
          </Row>
          <Row
            title="Text size"
            hint={
              <span className="inline-flex flex-wrap items-center gap-1">
                <Kbd>{MOD}</Kbd>
                <Kbd>+</Kbd> bigger, <Kbd>{MOD}</Kbd>
                <Kbd>−</Kbd> smaller, <Kbd>{MOD}</Kbd>
                <Kbd>0</Kbd> reset
              </span>
            }
          >
            <div className="flex items-center gap-1">
              <IconButton label="Smaller" onClick={() => zoomBy(-1)} disabled={settings.zoom <= ZOOM_STEPS[0]}>
                <Minus className="size-4" strokeWidth={1.75} />
              </IconButton>
              <button
                type="button"
                onClick={() => set("zoom", 1)}
                title="Reset to 100%"
                className="h-8 w-14 rounded-lg border border-line text-center font-mono text-[13px] tabular-nums text-ink-800 transition-colors hover:bg-ink-50"
              >
                {percent}%
              </button>
              <IconButton label="Bigger" onClick={() => zoomBy(1)} disabled={settings.zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}>
                <Plus className="size-4" strokeWidth={1.75} />
              </IconButton>
            </div>
          </Row>
          <Row title="Density" hint="Compact fits more conversations and messages on screen">
            <Segmented
              label="Density"
              value={settings.density}
              onChange={(v) => set("density", v)}
              options={[
                { value: "comfortable", label: "Comfortable" },
                { value: "compact", label: "Compact" },
              ]}
            />
          </Row>
        </Group>

        <Group title="Messages">
          <Row title="Send with" hint={settings.sendWith === "enter" ? "Shift + Enter starts a new line" : "Enter starts a new line"}>
            <Segmented
              label="Send with"
              value={settings.sendWith}
              onChange={(v) => set("sendWith", v)}
              options={[
                { value: "enter", label: "Enter" },
                { value: "mod-enter", label: `${MOD} + Enter` },
              ]}
            />
          </Row>
        </Group>

        <Group title="Notifications">
          <Row title="Show notifications" hint="When a message or task alert arrives and you are not looking at the app">
            <Switch label="Show notifications" checked={settings.notify} onChange={(v) => set("notify", v)} />
          </Row>
          <Row title="Play a sound" hint="Messages, task alerts and urgent alerts each sound different">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  playSound("alert", true);
                  if (settings.shake) shake();
                  if (settings.speak && hasVoice) speak("New task: a test alert");
                }}
                className="h-8 rounded-lg border border-line-strong px-3 text-[13px] font-medium text-ink-800 transition-colors hover:bg-ink-50"
              >
                Test
              </button>
              <Switch label="Play a sound" checked={settings.sound} onChange={(v) => set("sound", v)} />
            </div>
          </Row>
          <Row title="Read task alerts out loud" hint={hasVoice ? "A voice says which task needs you. People near you can hear it" : "This computer has no voice installed"}>
            <Switch label="Read task alerts out loud" checked={settings.speak && hasVoice} disabled={!hasVoice} onChange={(v) => set("speak", v)} />
          </Row>
          <Row title="Shake the app" hint="The window shakes and the bell rings when something arrives">
            <Switch label="Shake the app" checked={settings.shake} onChange={(v) => set("shake", v)} />
          </Row>
          <Row title="Flash the window" hint="When something arrives and the app is in the background">
            <Switch label="Flash the window" checked={settings.flashOnMessage} onChange={(v) => set("flashOnMessage", v)} />
          </Row>
          <Row title="Keep running when closed" hint="Messages and alerts still reach you. Quit from the Rankyfy Task tray icon">
            <Switch label="Keep running when closed" checked={settings.keepRunning} onChange={(v) => set("keepRunning", v)} />
          </Row>
        </Group>

        <Group title="Layout">
          <Row title="Show project details" hint="Opens the people, tasks and history panel on wide windows">
            <Switch label="Show project details" checked={settings.detailsByDefault} onChange={(v) => set("detailsByDefault", v)} />
          </Row>
          <Row title="Sidebar" hint={<span className="inline-flex items-center gap-1">Drag its edge to resize. <Kbd>{MOD}</Kbd><Kbd>B</Kbd> hides it</span>}>
            <Switch label="Show sidebar" checked={!settings.sidebarCollapsed} onChange={(v) => set("sidebarCollapsed", !v)} />
          </Row>
        </Group>
          </>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-5 py-3">
        {tab === "computer" ? (
          <button type="button" onClick={reset} className="text-[13px] font-medium text-ink-500 transition-colors hover:text-ink-900">
            Restore defaults
          </button>
        ) : (
          <span className="text-[13px] text-ink-500">Saved as you change it</span>
        )}
        <button type="button" onClick={onClose} className="h-8 rounded-lg bg-ink-900 px-4 text-[13.5px] font-medium text-surface transition-colors hover:bg-ink-800">
          Done
        </button>
      </div>
    </Modal>
  );
}
