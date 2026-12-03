'use client';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { $t } from '@/lib/i18n';

const ENGINE_CREDIT = '3d-force-graph (MIT) + three.js (MIT)';

/** Toolbar (same as the plugin: zoom/fit/auto-rotate/engine label/back to 2D). */
export function Graph3DToolbar({
  ready,
  autoRotate,
  onAutoRotateChange,
  onZoomIn,
  onZoomOut,
  onFit,
  onExit3D,
}: {
  ready: boolean;
  autoRotate: boolean;
  onAutoRotateChange: (_checked: boolean) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onExit3D: () => void;
}) {
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
      <Button
        variant="outline"
        size="sm"
        className="h-7 w-7 p-0 text-xs"
        onClick={onZoomIn}
        disabled={!ready}
        aria-label={$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.1')}
      >
        {$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.2')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-7 w-7 p-0 text-xs"
        onClick={onZoomOut}
        disabled={!ready}
        aria-label={$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.3')}
      >
        {$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.4')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-7 px-2 text-xs"
        onClick={onFit}
        disabled={!ready}
      >
        {$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.5')}
      </Button>
      <Switch
        id="graph3d-rotate"
        checked={autoRotate}
        onCheckedChange={onAutoRotateChange}
        disabled={!ready}
      />
      <label
        htmlFor="graph3d-rotate"
        className="cursor-pointer select-none text-xs text-muted-foreground"
      >
        {$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.6')}
      </label>
      <span className="flex-1" />
      <span title={ENGINE_CREDIT} className="text-xs text-muted-foreground">
        {$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.7', ENGINE_CREDIT)}
      </span>
      <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onExit3D}>
        {$t('components.dashboard.knowledge-graph3d.toolbar.Graph3DToolbar.8')}
      </Button>
    </div>
  );
}
