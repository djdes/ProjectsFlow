// Which product area a web API call belongs to. null: calls every screen makes on its own (shell,
// header widgets, badges, pictures) — they say nothing about what the person opened.

const PROJECT = String.raw`^/projects/[^/]+/`;

// First match wins. Paths are relative to /api.
const AREAS: ReadonlyArray<readonly [RegExp, string | null]> = [
  [/^\/(auth|platform|health|telemetry|push|security|public|app-errors|notifications|recent-task-views|help|attachments|avatars|email-actions|mailing|telegram-digest-actions)(\/|$)/, null],
  [/^\/me\/(telegram|notification-prefs)(\/|$)/, 'profile'],
  [/^\/me(\/|$)/, null],
  [/^\/integrations\/github\/me$/, null],
  [/^\/assignees\/awaiting-reply$/, null],
  [/^\/(assignees|inbox)(\/|$)/, 'inbox'],
  [/^\/projects(\/reorder(-favorites)?)?$/, null],
  [/^\/projects\/[^/]+$/, null],
  [new RegExp(`${PROJECT}tasks(/|$)`), 'board'],
  // `site/…` (convert, launch) is the studio; the bare `site` is a header widget of the board.
  [new RegExp(`${PROJECT}(app-backend|app-dashboard|site-editor|app-traffic|studio|site/|publish)`), 'studio'],
  [new RegExp(`${PROJECT}(activity|views|live|site|members|kanban-settings|kanban-columns|templates|properties|favorite|cover)(/|$)`), null],
  [new RegExp(`${PROJECT}(finance/summary|monitoring/(alerts|servers))$`), null],
  [new RegExp(`${PROJECT}(repository|repo|app-repo|commits|sync|commit-sync)(/|$)`), 'code'],
  [new RegExp(`${PROJECT}(automation|workflows|integrations)(/|$)`), 'automation'],
  [
    new RegExp(`${PROJECT}(dispatcher|dispatcher-candidates|git-token-delegation|notification-prefs|join-requests|group-hints|public-appearance|multi-task-worker|worker-overview|workspace-access|digest-settings|telegram-group|telegram-group-history)(/|$)`),
    'project-settings',
  ],
  // Other project sections: kb, secrets, analytics, finance, monitoring.
  [new RegExp(`${PROJECT}([a-z-]+)`), '$1'],
  [/^\/workspaces(\/(current|chat\/rooms))?$/, null],
  [/^\/workspaces\/[^/]+\/(members|feed|task-templates)(\/|$)/, null],
  [/^\/workspaces\/[^/]+\/chat(\/|$)/, 'chat'],
  [/^\/workspaces\//, 'workspace-settings'],
  [/^\/employees(\/|$)/, 'finance'],
  [/^\/agent\/tokens(\/|$)/, 'profile'],
  [/^\/desktop-notes(\/|$)/, 'notes'],
  [/^\/([a-z-]+)/, '$1'],
];

export function apiArea(path: string): string | null {
  // Express routes are case-insensitive.
  const lower = path.toLowerCase();
  for (const [pattern, area] of AREAS) {
    const match = pattern.exec(lower);
    if (!match) continue;
    return area === '$1' ? (match[1] ?? null) : area;
  }
  return null;
}
