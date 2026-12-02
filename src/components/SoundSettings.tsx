import { useState } from 'react';
import toast from 'react-hot-toast';
import {
  SOUND_OPTIONS,
  unlockAudio,
  getSoundSettings,
  saveSoundSettings,
  applySoundProfile,
  resetSoundSettings,
  formatPickupAnnouncement,
  playOrderAlert,
  playNewOrderNotification,
  playPickupReadyNotification,
  playMissedOrderReminder,
  playStockShortageAlert,
  type SoundSettingsConfig,
  type SoundPreset,
  type PickupMode,
  type NewOrderMode,
  type StockAlertMode,
  type MissedReminderSec,
} from '../utils/soundAlerts';

interface SoundSettingsProps {
  onSettingsChange?: (settings: SoundSettingsConfig) => void;
}

export default function SoundSettings({ onSettingsChange }: SoundSettingsProps) {
  const [settings, setSettings] = useState<SoundSettingsConfig>(() => getSoundSettings());
  const [testName, setTestName] = useState('Priya');

  const commit = (next: SoundSettingsConfig) => {
    setSettings(next);
    onSettingsChange?.(next);
  };

  const update = (patch: Partial<SoundSettingsConfig>, markCustom = true) => {
    unlockAudio();
    commit(saveSoundSettings(patch, markCustom));
  };

  const handleProfile = (profile: 'busy' | 'quiet') => {
    unlockAudio();
    const next = applySoundProfile(profile);
    commit(next);
    playOrderAlert(next.tone, next.volume);
    toast.success(profile === 'busy' ? 'Busy Kitchen profile active' : 'Quiet Café profile active');
  };

  const handleSelectTone = (tone: SoundPreset) => {
    unlockAudio();
    const next = saveSoundSettings({ tone });
    commit(next);
    playOrderAlert(tone, next.volume);
  };

  const handleReset = () => {
    unlockAudio();
    const next = resetSoundSettings();
    commit(next);
    toast.success('Audio settings reset to defaults');
  };

  const pickupPreview = formatPickupAnnouncement(14, testName, settings.pickupMode);

  const disabledClass = !settings.enabled ? 'opacity-45 pointer-events-none' : '';

  return (
    <div className="space-y-4 pb-6 text-[#F5F0E8]">
      {/* 1. Quick Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {[
          {
            id: 'busy' as const,
            title: 'Busy Kitchen',
            desc: 'Loud buzzer, voice callouts & 1m reminders',
          },
          {
            id: 'quiet' as const,
            title: 'Quiet Café',
            desc: 'Soft chimes only, no voice & gentle alerts',
          },
          {
            id: 'custom' as const,
            title: 'Custom',
            desc: 'Auto-selected when you fine-tune below',
          },
        ].map((p) => {
          const isSelected = settings.profile === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                if (p.id !== 'custom') handleProfile(p.id);
              }}
              className={`text-left p-3.5 rounded-2xl border transition-colors ${
                isSelected
                  ? 'bg-[#26231F] border-[#E5B35C]'
                  : 'bg-[#1C1A18] border-[#3A352E] hover:border-[#5A5247]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">{p.title}</span>
                <span
                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                    isSelected ? 'border-[#E5B35C]' : 'border-[#5A5247]'
                  }`}
                >
                  {isSelected && <span className="w-2 h-2 rounded-full bg-[#E5B35C]" />}
                </span>
              </div>
              <p className="text-xs text-[#9A9184] mt-1 leading-snug">{p.desc}</p>
            </button>
          );
        })}
      </div>

      {/* 2. Master Switch & Volume */}
      <div className="p-4 rounded-2xl bg-[#1C1A18] border border-[#3A352E] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white">All Terminal Sounds</div>
            <div className="text-xs text-[#9A9184] mt-0.5">
              {settings.enabled
                ? 'Saved automatically on this device'
                : 'Terminal is muted, including new orders'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => update({ enabled: !settings.enabled }, false)}
            aria-pressed={settings.enabled}
            className="flex items-center min-h-[44px]"
          >
            <span
              className={`w-11 h-6 rounded-full relative transition-colors ${
                settings.enabled ? 'bg-[#5CC97B]' : 'bg-[#3A352E]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  settings.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>

        <div className={`flex items-center gap-3 ${disabledClass}`}>
          <span className="text-xs font-medium text-[#9A9184] w-14">Volume</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.volume}
            onChange={(e) => update({ volume: Number(e.target.value) })}
            onMouseUp={() => playOrderAlert(settings.tone, settings.volume)}
            onTouchEnd={() => playOrderAlert(settings.tone, settings.volume)}
            aria-label="Master sound volume"
            className="flex-1 accent-[#E5B35C] cursor-pointer"
          />
          <span className="text-xs font-bold text-[#E5B35C] w-10 text-right tabular-nums">
            {settings.volume}%
          </span>
        </div>
      </div>

      {/* 3. New Order Alert & Tone Picker */}
      <div className={`p-4 rounded-2xl bg-[#1C1A18] border border-[#3A352E] space-y-3.5 ${disabledClass}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white">New Incoming Order</div>
            <div className="text-xs text-[#9A9184] mt-0.5">
              {settings.newOrderMode === 'voice'
                ? 'Plays chime, then speaks token & item count'
                : 'Plays your selected chime without voice'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              playNewOrderNotification({
                token: 14,
                items: [{ qty: 2 }, { qty: 1 }],
                tableId: 'Table 4',
              });
            }}
            className="shrink-0 min-h-[34px] px-3.5 rounded-full border border-[#3A352E] bg-[#121110] text-xs font-semibold text-[#E5B35C] hover:bg-[#E5B35C] hover:text-[#121110] transition-colors"
          >
            ▶ Test
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#121110] border border-[#3A352E]">
          {(
            [
              { id: 'sound', label: 'Chime only' },
              { id: 'voice', label: 'Chime + Voice' },
            ] as Array<{ id: NewOrderMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ newOrderMode: opt.id })}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                settings.newOrderMode === opt.id
                  ? 'bg-[#E5B35C] text-[#1A1206]'
                  : 'text-[#9A9184] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-[#3A352E] divide-y divide-[#3A352E] overflow-hidden bg-[#161513]">
          {SOUND_OPTIONS.filter((opt) => opt.id !== 'audio_file').map((opt) => {
            const isCurrent = settings.tone === opt.id;
            return (
              <div
                key={opt.id}
                onClick={() => handleSelectTone(opt.id)}
                className={`px-3.5 py-2.5 flex items-center justify-between cursor-pointer transition-colors ${
                  isCurrent ? 'bg-[#26231F]' : 'hover:bg-[#26231F]/50'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <span className="text-lg shrink-0">{opt.icon}</span>
                  <div className="truncate">
                    <div className="text-xs font-semibold text-white truncate">{opt.label}</div>
                    <div className="text-[11px] text-[#9A9184] truncate">{opt.desc}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectTone(opt.id);
                    }}
                    className="min-h-[28px] px-2.5 rounded-full border border-[#3A352E] bg-[#121110] text-[11px] font-semibold text-[#E5B35C] hover:bg-[#E5B35C] hover:text-[#121110] transition-colors"
                  >
                    Play
                  </button>
                  <span className="w-4 text-center text-[#5CC97B] font-bold text-xs">
                    {isCurrent ? '✓' : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Order Ready for Pickup Callout */}
      <div className={`p-4 rounded-2xl bg-[#1C1A18] border border-[#3A352E] space-y-3.5 ${disabledClass}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white">Order Ready Pickup Callout</div>
            <div className="text-xs text-[#9A9184] mt-0.5">
              Announces customer when you tap “Mark Ready” in Live Orders
            </div>
          </div>
          <button
            type="button"
            disabled={settings.pickupMode === 'off'}
            onClick={() => {
              unlockAudio();
              playPickupReadyNotification({ token: 14, customerName: testName });
            }}
            className="shrink-0 min-h-[34px] px-3.5 rounded-full border border-[#3A352E] bg-[#121110] text-xs font-semibold text-[#E5B35C] hover:bg-[#E5B35C] hover:text-[#121110] transition-colors"
          >
            ▶ Test
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#121110] border border-[#3A352E]">
          {(
            [
              { id: 'name', label: 'Name' },
              { id: 'number', label: 'Token no.' },
              { id: 'chime', label: 'Chime only' },
              { id: 'off', label: 'Off' },
            ] as Array<{ id: PickupMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ pickupMode: opt.id })}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                settings.pickupMode === opt.id
                  ? 'bg-[#E5B35C] text-[#1A1206]'
                  : 'text-[#9A9184] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="p-3 rounded-xl bg-[#121110] border border-[#3A352E] space-y-1">
          <div className="text-xs font-medium text-[#F5F0E8]">{pickupPreview.display}</div>
          <div
            className={`text-[11px] ${
              pickupPreview.usedFallback ? 'text-[#E5B35C]' : 'text-[#9A9184]'
            }`}
          >
            {pickupPreview.reason ||
              (settings.pickupMode === 'off'
                ? 'Counter device stays silent on Mark Ready. Customers still get phone alerts.'
    : settings.pickupMode === 'name'
    ? 'Fake or walk-up names (like “xyz” or “Counter”) auto-switch to token number.'
    : 'Customer names are never spoken aloud.')}
          </div>
        </div>

        {settings.pickupMode !== 'chime' && settings.pickupMode !== 'off' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {settings.pickupMode === 'name' && (
              <label className="flex items-center gap-2 text-xs text-[#9A9184]">
                Try a name
                <input
                  type="text"
                  value={testName}
                  onChange={(e) => setTestName(e.target.value)}
                  placeholder="e.g. Priya or xyz"
                  className="w-36 px-2.5 py-1.5 rounded-lg bg-[#121110] border border-[#3A352E] text-xs text-white focus:outline-none focus:border-[#E5B35C]"
                />
              </label>
            )}

            <label className="flex items-center gap-2 text-xs text-[#9A9184] ml-auto">
              Repeat
              <select
                value={settings.pickupRepeat}
                onChange={(e) => update({ pickupRepeat: Number(e.target.value) as 1 | 2 })}
                className="px-2.5 py-1.5 rounded-lg bg-[#121110] border border-[#3A352E] text-xs text-white focus:outline-none focus:border-[#E5B35C]"
              >
                <option value={1}>Once</option>
                <option value={2}>Twice</option>
              </select>
            </label>
          </div>
        )}
      </div>

      {/* 5. Missed Pending Order Reminder */}
      <div className={`p-4 rounded-2xl bg-[#1C1A18] border border-[#3A352E] flex flex-wrap items-center justify-between gap-3 ${disabledClass}`}>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">Missed Order Reminder</div>
          <div className="text-xs text-[#9A9184] mt-0.5">
            Re-chimes while any order sits untouched in Pending
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={settings.missedReminderSec}
            onChange={(e) =>
              update({ missedReminderSec: Number(e.target.value) as MissedReminderSec })
            }
            aria-label="Missed order reminder interval"
            className="px-3 py-2 rounded-xl bg-[#121110] border border-[#3A352E] text-xs font-semibold text-white focus:outline-none focus:border-[#E5B35C]"
          >
            <option value={0}>Off</option>
            <option value={30}>Every 30 sec</option>
            <option value={60}>Every 1 min</option>
            <option value={120}>Every 2 min</option>
          </select>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              playMissedOrderReminder([14]);
            }}
            className="min-h-[34px] px-3 rounded-full border border-[#3A352E] bg-[#121110] text-xs font-semibold text-[#E5B35C] hover:bg-[#E5B35C] hover:text-[#121110] transition-colors"
          >
            ▶
          </button>
        </div>
      </div>

      {/* 6. Stock Shortage Alerts */}
      <div className={`p-4 rounded-2xl bg-[#1C1A18] border border-[#3A352E] space-y-3 ${disabledClass}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white">Out-of-Stock Audio Alerts</div>
            <div className="text-xs text-[#9A9184] mt-0.5">
              Fires when an active recipe ingredient runs out (red banner still stays visible)
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              playStockShortageAlert(['Milk'], 14);
            }}
            className="shrink-0 min-h-[34px] px-3.5 rounded-full border border-[#3A352E] bg-[#121110] text-xs font-semibold text-[#E5B35C] hover:bg-[#E5B35C] hover:text-[#121110] transition-colors"
          >
            ▶ Test
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#121110] border border-[#3A352E]">
          {(
            [
              { id: 'voice', label: 'Voice + Buzz' },
              { id: 'sound', label: 'Buzz only' },
              { id: 'off', label: 'Silent' },
            ] as Array<{ id: StockAlertMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update({ stockAlertMode: opt.id })}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                settings.stockAlertMode === opt.id
                  ? 'bg-[#E5B35C] text-[#1A1206]'
                  : 'text-[#9A9184] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 7. Reset */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleReset}
          className="px-4 py-2 rounded-xl border border-[#3A352E] text-xs font-semibold text-[#9A9184] hover:text-white hover:border-[#5A5247] transition-colors"
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}