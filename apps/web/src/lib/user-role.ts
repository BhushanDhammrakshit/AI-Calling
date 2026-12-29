export function getCurrentRole(token = localStorage.getItem('accessToken')): string | null {
  const encodedPayload = token?.split('.')[1];
  if (!encodedPayload) return null;

  try {
    const normalized = encodedPayload.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(normalized)) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function isViewer(): boolean {
  return getCurrentRole()?.includes('viewer') ?? false;
}

export function canViewAIDebug(): boolean {
  const role = getCurrentRole();
  return role === 'business owner' || role === 'business manager' || role === 'owner' || role === 'admin';
}

export function isSuperAdmin(): boolean {
  return getCurrentRole() === 'super admin';
}
