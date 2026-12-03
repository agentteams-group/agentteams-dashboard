'use client';

import { useRef } from 'react';
import { toast } from 'sonner';
import {
  Sun,
  Moon,
  Contrast,
  Monitor,
  Palette,
  Plus,
  Trash2,
  Download,
  Upload,
  Lock,
  Blend,
  Droplets,
  Sparkles,
  Feather,
  Layers,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTheme } from '@/components/theme/theme-provider';
import { useThemeStore } from '@/lib/theme/theme-store';
import {
  EDITABLE_COLOR_GROUPS,
  EDITABLE_COLOR_LABELS,
  FONT_FAMILY_LABELS,
  FONT_SIZE_BOUNDS,
  RADIUS_BOUNDS,
  SPACING_BOUNDS,
  SYSTEM_THEME_ID,
  type ThemeFontFamily,
  type ThemeBase,
  type ThemeDefinition,
  type ThemeAnimationSpeed,
  type ThemeBackgroundType,
  type ThemeGradientDirection,
} from '@/lib/theme/types';
import {
  exportTheme,
  parseExportedTheme,
  slugifyThemeId,
  ThemeConfigError,
} from '@/lib/theme/config';
import { $t } from '@/lib/i18n';

/**
 * Settings → 外观 tab.
 * Theme switching, custom theme editor (≥30 visual parameters) and
 * JSON import/export.
 */

const LIGHT_PRESET: Record<string, string> = {
  '--primary': '#25282d',
  '--primary-foreground': '#ffffff',
  '--background': '#ffffff',
  '--foreground': '#22252a',
  '--card': '#ffffff',
  '--card-foreground': '#22252a',
  '--popover': '#ffffff',
  '--popover-foreground': '#22252a',
  '--secondary': '#f1f2f4',
  '--secondary-foreground': '#22252a',
  '--muted': '#f1f2f4',
  '--muted-foreground': '#6f747d',
  '--accent': '#eceef1',
  '--accent-foreground': '#22252a',
  '--border': '#e5e7eb',
  '--input': '#d4d7dc',
  '--ring': '#858b94',
  '--destructive': '#ef4444',
  '--destructive-foreground': '#ffffff',
};

const DARK_PRESET: Record<string, string> = {
  '--primary': '#e9ebef',
  '--primary-foreground': '#24262c',
  '--background': '#1b1d22',
  '--foreground': '#eeeff3',
  '--card': '#22252b',
  '--card-foreground': '#eeeff3',
  '--popover': '#25282e',
  '--popover-foreground': '#eeeff3',
  '--secondary': '#2b2e35',
  '--secondary-foreground': '#eeeff3',
  '--muted': '#2b2e35',
  '--muted-foreground': '#a5aab4',
  '--accent': '#2d3037',
  '--accent-foreground': '#eeeff3',
  '--border': '#34373e',
  '--input': '#41464f',
  '--ring': '#9198a4',
  '--destructive': '#f87171',
  '--destructive-foreground': '#ffffff',
};

/** Quick color scheme presets for one-click application. */
const COLOR_SCHEMES: Record<string, { label: string; variables: Record<string, string> }> = {
  emerald: {
    get label() { return $t('components.dashboard.settings.theme-tab.COLOR_SCHEMES.1'); },
    variables: {
      '--primary': '#10b981',
      // Dark foreground: white on #10b981 is only ~2.5:1 (UI-05).
      '--primary-foreground': '#052e16',
      '--background': '#0a0a0a',
      '--foreground': '#fafafa',
      '--card': '#171717',
      '--card-foreground': '#fafafa',
      '--destructive': '#f87171',
      '--border': '#3f3f46',
    },
  },
  ocean: {
    get label() { return $t('components.dashboard.settings.theme-tab.COLOR_SCHEMES.2'); },
    variables: {
      '--primary': '#3b82f6',
      '--primary-foreground': '#ffffff',
      '--background': '#0f172a',
      '--foreground': '#f1f5f9',
      '--card': '#1e293b',
      '--card-foreground': '#f1f5f9',
      '--destructive': '#ef4444',
      '--border': '#334155',
    },
  },
  amber: {
    get label() { return $t('components.dashboard.settings.theme-tab.COLOR_SCHEMES.3'); },
    variables: {
      '--primary': '#f59e0b',
      '--primary-foreground': '#ffffff',
      '--background': '#1c1917',
      '--foreground': '#fafaf9',
      '--card': '#292524',
      '--card-foreground': '#fafaf9',
      '--destructive': '#ef4444',
      '--border': '#44403c',
    },
  },
  violet: {
    get label() { return $t('components.dashboard.settings.theme-tab.COLOR_SCHEMES.4'); },
    variables: {
      '--primary': '#8b5cf6',
      '--primary-foreground': '#ffffff',
      '--background': '#0d0b14',
      '--foreground': '#faf5ff',
      '--card': '#1e1a2e',
      '--card-foreground': '#faf5ff',
      '--destructive': '#f43f5e',
      '--border': '#2d2640',
    },
  },
  slate: {
    get label() { return $t('components.dashboard.settings.theme-tab.COLOR_SCHEMES.5'); },
    variables: {
      '--primary': '#64748b',
      '--primary-foreground': '#ffffff',
      '--background': '#0f172a',
      '--foreground': '#f8fafc',
      '--card': '#1e293b',
      '--card-foreground': '#f8fafc',
      '--destructive': '#ef4444',
      '--border': '#334155',
    },
  },
};

function themeIcon(id: string, base: ThemeBase) {
  if (id === 'high-contrast') return <Contrast className="w-4 h-4" />;
  return base === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />;
}

export function ThemeTab() {
  const { theme, setTheme, themes, resolvedTheme, locked } = useTheme();
  const addCustomTheme = useThemeStore((s) => s.addCustomTheme);
  const updateCustomTheme = useThemeStore((s) => s.updateCustomTheme);
  const removeCustomTheme = useThemeStore((s) => s.removeCustomTheme);
  const customThemes = useThemeStore((s) => s.customThemes);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const editingTheme =
    themes.find((t) => t.id === theme && !t.builtin && !t.enterprise) ?? null;

  const handleCreateCustom = () => {
    const base: ThemeBase = resolvedTheme.base;
    const taken = new Set(themes.map((t) => t.id));
    const id = slugifyThemeId(`my-theme`, taken);
    const themeDef: ThemeDefinition = {
      id,
      name: $t('components.dashboard.settings.theme-tab.handleCreateCustom.1'),
      base,
      variables: { ...(base === 'dark' ? DARK_PRESET : LIGHT_PRESET) },
      radius: 0.625,
      fontSize: 16,
    };
    addCustomTheme(themeDef);
    setTheme(id);
    toast.success($t('components.dashboard.settings.theme-tab.handleCreateCustom.2'));
  };

  const handleDelete = (id: string) => {
    removeCustomTheme(id);
    toast.success($t('components.dashboard.settings.theme-tab.handleDelete.1'));
  };

  const handleExport = () => {
    if (!editingTheme) return;
    const json = exportTheme(editingTheme);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentteams-theme-${editingTheme.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseExportedTheme(text);
      addCustomTheme(imported);
      setTheme(imported.id);
      toast.success($t('components.dashboard.settings.theme-tab.handleImportFile.1', imported.name));
    } catch (err) {
      const message = err instanceof ThemeConfigError ? err.message : $t('components.dashboard.settings.theme-tab.handleImportFile.2');
      toast.error(message);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Theme picker ─────────────────────────────── */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <Palette className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.theme-tab.ThemeTab.1')}
        </Label>
        {locked && (
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <Lock className="w-3 h-3" />
            {$t('components.dashboard.settings.theme-tab.ThemeTab.2')}
          </p>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <ThemeCard
            active={theme === SYSTEM_THEME_ID}
            disabled={locked}
            onClick={() => setTheme(SYSTEM_THEME_ID)}
            icon={<Monitor className="w-4 h-4" />}
            label={$t('components.dashboard.settings.theme-tab.ThemeTab.3')}
          />
          {themes.map((t) => (
            <ThemeCard
              key={t.id}
              active={theme === t.id}
              disabled={locked}
              onClick={() => setTheme(t.id)}
              icon={themeIcon(t.id, t.base)}
              label={t.nameZh || t.name}
              badges={[
                ...(t.builtin ? [$t('components.dashboard.settings.theme-tab.ThemeTab.4')] : []),
                ...(t.enterprise ? [$t('components.dashboard.settings.theme-tab.ThemeTab.5')] : []),
                ...(!t.builtin && !t.enterprise ? [$t('components.dashboard.settings.theme-tab.ThemeTab.6')] : []),
              ]}
            />
          ))}
        </div>
      </div>

      {/* ── Custom theme management ──────────────────── */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>{$t('components.dashboard.settings.theme-tab.ThemeTab.7')}</Label>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleCreateCustom} disabled={locked}>
              <Plus className="w-3.5 h-3.5 mr-1" />
              {$t('components.dashboard.settings.theme-tab.ThemeTab.8')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={locked}
            >
              <Upload className="w-3.5 h-3.5 mr-1" />
              {$t('components.dashboard.settings.theme-tab.ThemeTab.9')}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeTab.10')}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportFile(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {customThemes.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.settings.theme-tab.ThemeTab.11')}
          </p>
        )}

        {customThemes.map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-2 rounded-lg border p-2.5 text-sm"
          >
            {themeIcon(t.id, t.base)}
            <span className="flex-1 truncate">{t.nameZh || t.name}</span>
            <Badge variant="outline" className="text-xs">
              {t.base === 'dark' ? $t('components.dashboard.settings.theme-tab.ThemeTab.12') : $t('components.dashboard.settings.theme-tab.ThemeTab.13')}
            </Badge>
            {theme === t.id && (
              <Button variant="outline" size="sm" onClick={handleExport}>
                <Download className="w-3.5 h-3.5 mr-1" />
                {$t('components.dashboard.settings.theme-tab.ThemeTab.14')}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-destructive"
              onClick={() => handleDelete(t.id)}
              disabled={locked}
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeTab.15', t.name)}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>

      {/* ── Editor ───────────────────────────────────── */}
      {editingTheme && (
        <ThemeEditor
          key={editingTheme.id}
          theme={editingTheme}
          onChange={(next) => updateCustomTheme(next)}
        />
      )}
    </div>
  );
}

function ThemeCard({
  active,
  disabled,
  onClick,
  icon,
  label,
  badges = [],
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badges?: string[];
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg border p-3 text-left text-sm transition-colors flex flex-col gap-1.5 ${
        active
          ? 'border-primary bg-primary/5 ring-1 ring-primary'
          : 'border-border hover:border-primary/50'
      } disabled:opacity-50 disabled:cursor-not-allowed`}
    >
      <span className="flex items-center gap-1.5">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      {badges.length > 0 && (
        <span className="flex gap-1">
          {badges.map((b) => (
            <Badge key={b} variant="secondary" className="text-xs px-1 h-4">
              {b}
            </Badge>
          ))}
        </span>
      )}
    </button>
  );
}

function ThemeEditor({
  theme,
  onChange,
}: {
  theme: ThemeDefinition;
  onChange: (_next: ThemeDefinition) => void;
}) {
  const variables = theme.variables ?? {};

  const setColor = (key: string, value: string) => {
    onChange({ ...theme, variables: { ...variables, [key]: value } });
  };

  const applyPreset = (presetVars: Record<string, string>) => {
    onChange({
      ...theme,
      variables: { ...variables, ...presetVars },
    });
    toast.success($t('components.dashboard.settings.theme-tab.applyPreset.1'));
  };

  const updateNumber = (key: keyof ThemeDefinition, value: number) => {
    onChange({ ...theme, [key]: value });
  };

  return (
    <div className="space-y-4 rounded-lg border p-4" data-testid="theme-editor">
      <Label className="flex items-center gap-2">
        <Palette className="w-3.5 h-3.5" />
        {$t('components.dashboard.settings.theme-tab.ThemeEditor.1', theme.nameZh || theme.name)}
      </Label>

      {/* Name and base */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.2')}</Label>
          <Input
            value={theme.nameZh || theme.name}
            onChange={(e) => onChange({ ...theme, nameZh: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.3')}</Label>
          <Select
            value={theme.base}
            onValueChange={(value) => onChange({ ...theme, base: value as ThemeBase })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="light">{$t('components.dashboard.settings.theme-tab.ThemeEditor.4')}</SelectItem>
              <SelectItem value="dark">{$t('components.dashboard.settings.theme-tab.ThemeEditor.5')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Quick color scheme presets */}
      <div className="space-y-2">
        <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.6')}</Label>
        <div className="flex flex-wrap gap-2">
          {Object.entries(COLOR_SCHEMES).map(([id, preset]) => (
            <Button
              key={id}
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => applyPreset(preset.variables)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Grouped color parameters */}
      {EDITABLE_COLOR_GROUPS.map((group) => (
        <div key={group.label} className="space-y-2">
          <Label className="text-xs text-muted-foreground">{group.label}</Label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {group.keys.map((key) => {
              const cssVar = `--${key}`;
              const value = variables[cssVar] ?? '#888888';
              const safeHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#888888';
              return (
                <div key={key} className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    {EDITABLE_COLOR_LABELS[key]}
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      aria-label={EDITABLE_COLOR_LABELS[key]}
                      value={safeHex}
                      onChange={(e) => setColor(cssVar, e.target.value)}
                      className="h-8 w-9 rounded border border-border bg-transparent p-0.5 cursor-pointer"
                    />
                    <Input
                      value={value}
                      onChange={(e) => setColor(cssVar, e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* ── Visual Effects Section ──────────────────── */}
      <div className="border-t pt-4 space-y-4">
        <Label className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.theme-tab.ThemeEditor.7')}
        </Label>

        {/* Animation Speed */}
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.8')}</Label>
          <Select
            value={theme.animationSpeed ?? 'normal'}
            onValueChange={(value) => onChange({ ...theme, animationSpeed: value as ThemeAnimationSpeed })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{$t('components.dashboard.settings.theme-tab.ThemeEditor.9')}</SelectItem>
              <SelectItem value="slow">{$t('components.dashboard.settings.theme-tab.ThemeEditor.10')}</SelectItem>
              <SelectItem value="normal">{$t('components.dashboard.settings.theme-tab.ThemeEditor.11')}</SelectItem>
              <SelectItem value="fast">{$t('components.dashboard.settings.theme-tab.ThemeEditor.12')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Background Type */}
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.13')}</Label>
          <div className="grid grid-cols-5 gap-2">
            {([
              { value: 'solid', label: $t('components.dashboard.settings.theme-tab.ThemeEditor.14'), icon: <Zap className="w-3.5 h-3.5" /> },
              { value: 'gradient', label: $t('components.dashboard.settings.theme-tab.ThemeEditor.15'), icon: <Blend className="w-3.5 h-3.5" /> },
              { value: 'mesh', label: $t('components.dashboard.settings.theme-tab.ThemeEditor.16'), icon: <Layers className="w-3.5 h-3.5" /> },
              { value: 'noise', label: $t('components.dashboard.settings.theme-tab.ThemeEditor.17'), icon: <Feather className="w-3.5 h-3.5" /> },
              { value: 'particles', label: $t('components.dashboard.settings.theme-tab.ThemeEditor.18'), icon: <Sparkles className="w-3.5 h-3.5" /> },
            ] as const).map(({ value, label, icon }) => (
              <button
                key={value}
                onClick={() => onChange({ ...theme, backgroundType: value as ThemeBackgroundType })}
                className={`flex flex-col items-center gap-1 p-2 rounded-md border text-xs transition-colors ${
                  theme.backgroundType === value
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border hover:border-primary/50'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Gradient Controls (shown when gradient/mesh selected) */}
        {(theme.backgroundType === 'gradient' || theme.backgroundType === 'mesh') && (
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.19')}</Label>
            <Select
              value={theme.gradientDirection ?? 'to-br'}
              onValueChange={(value) => onChange({ ...theme, gradientDirection: value as ThemeGradientDirection })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="to-t">{$t('components.dashboard.settings.theme-tab.ThemeEditor.20')}</SelectItem>
                <SelectItem value="to-tr">{$t('components.dashboard.settings.theme-tab.ThemeEditor.21')}</SelectItem>
                <SelectItem value="to-r">{$t('components.dashboard.settings.theme-tab.ThemeEditor.22')}</SelectItem>
                <SelectItem value="to-br">{$t('components.dashboard.settings.theme-tab.ThemeEditor.23')}</SelectItem>
                <SelectItem value="to-b">{$t('components.dashboard.settings.theme-tab.ThemeEditor.24')}</SelectItem>
                <SelectItem value="to-bl">{$t('components.dashboard.settings.theme-tab.ThemeEditor.25')}</SelectItem>
                <SelectItem value="to-l">{$t('components.dashboard.settings.theme-tab.ThemeEditor.26')}</SelectItem>
                <SelectItem value="to-tl">{$t('components.dashboard.settings.theme-tab.ThemeEditor.27')}</SelectItem>
                <SelectItem value="radial">{$t('components.dashboard.settings.theme-tab.ThemeEditor.28')}</SelectItem>
                <SelectItem value="conic">{$t('components.dashboard.settings.theme-tab.ThemeEditor.29')}</SelectItem>
              </SelectContent>
            </Select>

            <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.30')}</Label>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.31', i + 1)}
                    value={theme.gradientColors?.[i] ?? (i === 0 ? '#10b981' : i === 1 ? '#3b82f6' : '#8b5cf6')}
                    onChange={(e) => {
                      const colors = [...(theme.gradientColors ?? [''])];
                      colors[i] = e.target.value;
                      onChange({ ...theme, gradientColors: colors });
                    }}
                    className="h-8 w-9 rounded border border-border bg-transparent p-0.5 cursor-pointer"
                  />
                  <Input
                    value={theme.gradientColors?.[i] ?? ''}
                    onChange={(e) => {
                      const colors = [...(theme.gradientColors ?? [''])];
                      colors[i] = e.target.value;
                      onChange({ ...theme, gradientColors: colors });
                    }}
                    placeholder={$t('components.dashboard.settings.theme-tab.ThemeEditor.32', i + 1)}
                    className="h-8 text-xs font-mono w-28"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Noise opacity (shown when noise selected) */}
        {theme.backgroundType === 'noise' && (
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              {$t('components.dashboard.settings.theme-tab.ThemeEditor.33', theme.noiseOpacity ?? 0.03)}
            </Label>
            <input
              type="range"
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.34')}
              min={0}
              max={0.15}
              step={0.005}
              value={theme.noiseOpacity ?? 0.03}
              onChange={(e) => updateNumber('noiseOpacity', Number(e.target.value))}
              className="w-full accent-[var(--primary)]"
            />
          </div>
        )}

        {/* Particle density (shown when particles selected) */}
        {theme.backgroundType === 'particles' && (
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              {$t('components.dashboard.settings.theme-tab.ThemeEditor.35', theme.particleDensity ?? 30)}
            </Label>
            <input
              type="range"
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.36')}
              min={0}
              max={100}
              step={5}
              value={theme.particleDensity ?? 30}
              onChange={(e) => updateNumber('particleDensity', Number(e.target.value))}
              className="w-full accent-[var(--primary)]"
            />
          </div>
        )}
      </div>

      {/* ── Surface Transparency Section ────────────── */}
      <div className="border-t pt-4 space-y-4">
        <Label className="flex items-center gap-2">
          <Droplets className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.theme-tab.ThemeEditor.37')}
        </Label>

        {/* Surface transparency */}
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">
            {$t('components.dashboard.settings.theme-tab.ThemeEditor.38', typeof theme.surfaceTransparency === 'number' ? theme.surfaceTransparency.toFixed(2) : '1.00')}
          </Label>
          <input
            type="range"
            aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.39')}
            min={0}
            max={1}
            step={0.01}
            value={theme.surfaceTransparency ?? 1}
            onChange={(e) => updateNumber('surfaceTransparency', Number(e.target.value))}
            className="w-full accent-[var(--primary)]"
          />
        </div>

        {/* Backdrop blur */}
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">
            {$t('components.dashboard.settings.theme-tab.ThemeEditor.40', typeof theme.backdropBlur === 'number' ? theme.backdropBlur : 0)}
          </Label>
          <input
            type="range"
            aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.41')}
            min={0}
            max={40}
            step={1}
            value={theme.backdropBlur ?? 0}
            onChange={(e) => updateNumber('backdropBlur', Number(e.target.value))}
            className="w-full accent-[var(--primary)]"
          />
        </div>
      </div>

      {/* ── Typography Section ──────────────────────── */}
      <div className="border-t pt-4 space-y-4">
        <Label className="flex items-center gap-2">
          <Feather className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.theme-tab.ThemeEditor.42')}
        </Label>

        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.43')}</Label>
          <Select
            value={theme.fontFamily}
            onValueChange={(value) => onChange({ ...theme, fontFamily: value as ThemeFontFamily })}
          >
            <SelectTrigger>
              <SelectValue placeholder={$t('components.dashboard.settings.theme-tab.ThemeEditor.44')} />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FONT_FAMILY_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* ── Layout Section ─────────────────────────── */}
      <div className="border-t pt-4 space-y-4">
        <Label className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.theme-tab.ThemeEditor.45')}
        </Label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              {$t('components.dashboard.settings.theme-tab.ThemeEditor.46', theme.radius ?? 0.625)}
            </Label>
            <input
              type="range"
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.47')}
              min={RADIUS_BOUNDS.min}
              max={RADIUS_BOUNDS.max}
              step={RADIUS_BOUNDS.step}
              value={theme.radius ?? 0.625}
              onChange={(e) => onChange({ ...theme, radius: Number(e.target.value) })}
              className="w-full accent-[var(--primary)]"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              {$t('components.dashboard.settings.theme-tab.ThemeEditor.48', theme.fontSize ?? 16)}
            </Label>
            <input
              type="range"
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.49')}
              min={FONT_SIZE_BOUNDS.min}
              max={FONT_SIZE_BOUNDS.max}
              step={FONT_SIZE_BOUNDS.step}
              value={theme.fontSize ?? 16}
              onChange={(e) => onChange({ ...theme, fontSize: Number(e.target.value) })}
              className="w-full accent-[var(--primary)]"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              {$t('components.dashboard.settings.theme-tab.ThemeEditor.50', theme.spacing ?? 0.25)}
            </Label>
            <input
              type="range"
              aria-label={$t('components.dashboard.settings.theme-tab.ThemeEditor.51')}
              min={SPACING_BOUNDS.min}
              max={SPACING_BOUNDS.max}
              step={SPACING_BOUNDS.step}
              value={theme.spacing ?? 0.25}
              onChange={(e) => onChange({ ...theme, spacing: Number(e.target.value) })}
              className="w-full accent-[var(--primary)]"
            />
          </div>
        </div>
      </div>

      {/* ── Advanced CSS ────────────────────────────── */}
      <div className="border-t pt-4 space-y-4">
        <Label className="flex items-center gap-2">
          <Zap className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.theme-tab.ThemeEditor.52')}
        </Label>

        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings.theme-tab.ThemeEditor.53')}</Label>
          <Input
            placeholder={$t('components.dashboard.settings.theme-tab.ThemeEditor.54')}
            value={theme.bodyClass ?? ''}
            onChange={(e) => onChange({ ...theme, bodyClass: e.target.value || undefined })}
          />
        </div>
      </div>
    </div>
  );
}
