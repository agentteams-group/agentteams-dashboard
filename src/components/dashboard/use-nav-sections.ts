'use client';

import { useMemo } from 'react';
import {
  navItems,
  navAreas,
  navGroups,
  legacyNavGroups,
  isNavItemVisible,
  type NavItem,
  type DeploymentMode,
} from './nav-items';
import type { NavArea } from '@/lib/nav-hash';

/**
 * Sidebar section grouping for the two navigation modes (PRD §5.2 / §5.4):
 *
 * - Workbench (default): two areas — workbench and console
 *   (console) — each subdivided into labelled groups.
 * - Classic (classicNavigation on): the v1.x flat basics/runtime/resource center
 *   grouping, kept for one release cycle as a migration aid.
 */

export interface NavGroupSection {
  key: string;
  label: string;
  items: NavItem[];
}

export interface NavAreaSection {
  key: string;
  label: string | null;
  groups: NavGroupSection[];
}

export function useNavSections(
  mode: DeploymentMode | null | undefined,
  taskBoardVisible: boolean,
  userLevel: number,
  classicNavigation: boolean
): NavAreaSection[] {
  return useMemo(() => {
    const visible = navItems.filter((item) =>
      isNavItemVisible(item, mode, taskBoardVisible, userLevel)
    );

    if (classicNavigation) {
      return [
        {
          key: 'classic',
          label: null,
          groups: legacyNavGroups
            .map((group) => ({
              key: `legacy-${group.id}`,
              label: group.label,
              items: visible.filter((item) => item.legacyGroup === group.id),
            }))
            .filter((group) => group.items.length > 0),
        },
      ];
    }
    // F7.1: the Workbench sidebar hides old resource entries already merged into the container (resources tab);
    // sectionMap/deep links keep the original sections reachable (no functionality removed).
    const workbenchVisible = visible.filter((item) => !item.mergedInto);

    return navAreas.map((area) => ({
      key: area.id,
      label: area.label,
      groups: navGroups
        .filter((group) => group.area === area.id)
        .map((group) => ({
          key: `${area.id}-${group.id}`,
          label: group.label,
          items: workbenchVisible.filter(
            (item) => item.area === (area.id as NavArea) && item.group === group.id
          ),
        }))
        .filter((group) => group.items.length > 0),
    }));
  }, [mode, taskBoardVisible, userLevel, classicNavigation]);
}
