// The sidebar's commands (nocturne.<c>, keys.json's layout:nocturne section
// and the palette send them; sky.ts's loop hands each here): see sky.ts init.

import type { AsyncContext } from "gpui-kit";
import type Sky from "./sky.ts";
import { toggleKeys, jarCommand } from "./sky-keys.ts";
import { databasesCommand, openAsCommand } from "./inpane.ts";
import { pathCommand, focusFiles } from "./files.ts";
import { toggleGit, openWorktrees } from "./git.ts";
import { togglePicker } from "./picker.ts";
import { openScratchpad, copyScratchpadPath } from "./scratchpad.ts";
import { toggleGithub, githubForm } from "./github.ts";
import { toggleDeck, lastFailed, grantAppManagement } from "./scripts.ts";
import { toggleProcs } from "./procs.ts";
import { gridify } from "./gridify.ts";
import { openNewMenu } from "./newmenu.ts";
import { openSpacePicker } from "./newspace.ts";
import { dockFocused, dockWeb, dockShell, dockFiles } from "./kit.ts";
import { toastKey } from "./toast.ts";
import { dismissUpdate } from "./screens.ts";

/** Runs sidebar command `c` (its name without "nocturne."). */
export function skyCommand(sky: Sky, c: string, cx: AsyncContext): void {
  if (c === "focus") sky.takeKeys();
  else if (c === "sidebar") toggleKeys(sky);
  else if (c === "next") sky.spaces.step(1);
  else if (c === "prev") sky.spaces.step(-1);
  else if (c === "fold") sky.fold(cx);
  // nocturne.git:pane / :tab / :window or :{"as", folder?, on?} (github, scripts too): inpane.ts.
  else if (databasesCommand(c)) { /* a connection sent to the Databases window, or it opened */ }
  else if (pathCommand(c, cx)) { /* nocturne.copy-path / nocturne.reveal (files.ts) */ }
  else if (openAsCommand(c)) { /* opened */ }
  else if (c === "git" || c === "lazygit") toggleGit();
  else if (c === "diff") toggleGit({ review: true });
  else if (c === "worktrees") openWorktrees();
  else if (c === "files") focusFiles();
  else if (c === "picker") togglePicker("files");
  else if (c === "grep") togglePicker("grep");
  else if (c === "scratchpad" || c === "scratchpad-tab") sky.fx?.run(openScratchpad(c === "scratchpad-tab"));
  else if (c === "scratchpad-copy-path") sky.fx?.run(copyScratchpadPath(cx));
  else if (c === "github") toggleGithub();
  else if (c === "github-pr") githubForm("pr");
  else if (c === "github-run") githubForm("run");
  else if (c === "scripts") toggleDeck({ centered: true });
  else if (c === "scripts-again") toggleDeck({ centered: true, again: true });
  else if (c === "scripts-failed") toggleDeck({ centered: true, focus: "runs", show: lastFailed() });
  else if (c === "scripts-grant") grantAppManagement();
  else if (c === "procs") toggleProcs({ centered: true });
  else if (c === "ports") toggleProcs({ centered: true, tab: "ports" });
  else if (c === "gridify") sky.fx?.run(gridify());
  else if (c === "new") openNewMenu({ centered: true });
  else if (c === "space-new") openSpacePicker();
  else if (jarCommand(c)) { /* pinned, moved in the jar, or the tab sent to a space */ }
  else if (c === "dock") dockFocused();
  else if (c === "dock-web") dockWeb();
  else if (c === "dock-shell") dockShell();
  else if (c === "dock-files") dockFiles();
  else if (c === "agent-next") sky.walk(1);
  else if (c === "agent-prev") sky.walk(-1);
  // With no toast on show, closing one closes the update note.
  else if (c === "toast" || c === "toast-close" || c === "toast-dismiss") {
    if (!toastKey(c) && c !== "toast") dismissUpdate();
  } else if (c === "update-close") dismissUpdate();
}
