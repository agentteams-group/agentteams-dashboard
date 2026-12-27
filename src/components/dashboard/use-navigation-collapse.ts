import { useCallback, useState } from 'react';

// null means the view is inactive. Each new focus starts collapsed.
function useFocusedCollapse() {
  const [collapsed, setCollapsed] = useState<boolean | null>(null);
  const focus = useCallback((active: boolean) => {
    setCollapsed(current => active ? current ?? true : null);
  }, []);
  return { collapsed, setCollapsed, focus };
}

export function useNavigationCollapse() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const topic = useFocusedCollapse();
  const task = useFocusedCollapse();
  const compactNavigation = task.collapsed ?? topic.collapsed ?? sidebarCollapsed;

  function toggleNavigation() {
    if (task.collapsed !== null) task.setCollapsed(!task.collapsed);
    else if (topic.collapsed !== null) topic.setCollapsed(!topic.collapsed);
    else setSidebarCollapsed(!sidebarCollapsed);
  }

  return { compactNavigation, toggleNavigation, topicFocused: topic.collapsed !== null,
    focusTopic: topic.focus, focusTask: task.focus };
}
