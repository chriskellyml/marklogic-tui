# MarkLogic Workbench desktop preview

A Tauri 2 desktop application with React, TypeScript, Vite and CodeMirror. Both
the terminal app and desktop app use `crates/marklogic-core` for MarkLogic
connections, authentication, configuration, query files and XQuery imports.

## Run

Install Node.js 22.12+ (or a newer supported LTS), Rust, and the platform's
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

From this directory:

```sh
npm install
npm run tauri dev
```

`npm run dev` runs only the frontend in a browser. Native server profiles, file
access and query execution require the Tauri app. The browser displays a message
explaining how to launch it.

Build the optimized desktop application for normal use:

```sh
npm run tauri build -- --bundles app
```

On macOS it is created at `../target/release/bundle/macos/MarkLogic Workbench.app`.

The packaged macOS app has an **Update app** button in its title bar. It builds
the current local checkout (including uncommitted changes), installs the newly
built bundle in the same location, then automatically opens the updated app and closes the old one. If the query has unsaved edits, it asks before discarding them; you can save and choose **Restart updated app** to finish.
It does not pull from Git. The checkout, Node/npm, Rust and Tauri prerequisites
must still be available on that machine. The first update uses a separate build
directory and may take several minutes. Development-mode and other-platform
instances cannot update themselves this way.

The existing terminal commands still work from the repository root:

```sh
cargo run
cargo build --release
```

The workspace's default members exclude the desktop app, so building the TUI
does not require frontend tools or desktop webview libraries.

## MLCP document transfers

Workbench downloads Gradle, ml-gradle and MLCP automatically on first use.
Java 17 or newer must be installed and available to the desktop app.

1. In **MLCP → Pull**, select a saved profile, app server and database. Choose
   all documents, collections or directory URIs such as `/orders/`. **Preview
   URIs** shows up to 50 matching document URIs using the selected database's
   URI lexicon.
2. Choose a local folder and click **Pull archive**. Each job has its own
   `mlcp-job-<id>` folder within it. Exports use timestamped folders, or the
   job's `latest` folder when replacement is selected. A failed pull retains
   the previous archive.
3. Select a saved download in the right sidebar, or browse to an existing MLCP
   archive. Select a destination, then click **Push archive** and check the
   destination in the confirmation.

The left sidebar lists jobs and their download counts. Rename jobs and downloads
in their respective sidebars. Job definitions are saved in the current Workbench
session. The latest pull log is stored in the job's data folder and shown when
you select the job. Deleting a job offers a choice to keep or delete its data.

Both selectors start with the active workbench connection. You can select them
independently and push the same archive repeatedly, including back to the
source. The selected endpoints must support MLCP, and the saved accounts need
the [MLCP roles and document access](https://docs.progress.com/bundle/marklogic-server-use-mlcp-11/page/topics/installation-and-configuration/security-considerations.html)
for the operation. Imports use the original document URIs and can replace
matching documents. Clear **Copy document permissions** if you want MLCP to use
the destination's defaults. The archive remains available for retry if a push
fails after writing some documents.

TLS uses the selected app server's setting. For profiles that verify certificates,
use an MLCP release with truststore support. Workbench uses Java's default
`cacerts` or the `MLCP_TRUSTSTORE` and `MLCP_TRUSTSTORE_PASSWORD` environment
variables when a custom truststore is needed.

## REST

The **REST** workspace is a request client for the selected MarkLogic environment.
The base URL follows the selected server and app-server protocol and port;
requests use relative paths such as `/v1/search`. Authentication and TLS settings
come from the saved server profile, and requests run through the native client.
REST endpoints use the app server's database context; changing the Query database
selector does not automatically add a database override to REST requests.

The REST user control shows the selected profile username. Click it to use
temporary credentials for REST requests, or return to the environment user. An
override is shown in white on red, applies to the current server and app server,
and is cleared when switching environments or closing the app. The override
password stays in memory; it is not saved in requests or configuration. For an
application-level profile, choose the HTTP authentication method to use for the
override. Remove any request `Authorization` header before using the override.
The embedded logs and the OpenAPI and Rewriter explorers continue to use the
environment's credentials.

The **OpenAPI** explorer tab discovers files named like `openapi.yml`,
`openapi.yaml` or `openapi.json` in the selected modules database. A dropdown
switches between specs; Refresh downloads the latest version. Operations are
grouped by tag and populate editable requests, including path/query/header
parameters, defaults, examples and body templates. Generated requests are saved
locally, so selecting an operation again preserves your edits. OpenAPI 3.x and
Swagger 2.0 are supported, including references within the same document.
External references and multipart uploads show a manual-setup explanation.
Spec hosts and security definitions are overridden by the selected environment;
the server's API base path is retained. Required parameters must be filled in
before sending. The REST sidebar defaults to 420 pixels and retains its resized width.

The **Rewriter** tab reads the selected app server's configured URL rewriter and
its actual modules database/root. Declarative XML rewriters and App Services
REST request definitions become grouped request starters. Nested method rules,
common path captures, version alternatives, query matching conditions and header
conditions populate editable requests. Parameters added by the rewriter remain
server-side. Select a route to inspect its original pattern and dispatch target;
Refresh reloads the configuration and XML, and View rewriter XML shows the source.
The account needs configuration and module-read privileges (plus document-get
for filesystem modules). No rewriter and executable rewriters have explicit empty
states. Complex regex shapes require a manually entered path. Route starters
are inferred from the rules, not a simulation of their execution; body schemas
and application validation are not available from the rewriter alone.

- Create, rename, duplicate, delete and filter locally saved requests. Drafts
  autosave on this machine and can be reused across environments.
- Organize requests into collections; existing requests start in Scratch. Choose
  a collection in the request header, or create one in the explorer. Use `/`
  in a collection name to create nested folders. Expand or fold collections,
  drag requests or collections onto a destination, and pin collections for
  quick access. Drag a collection to the root drop area to move it out of a folder.
- Save named sets of parameters, headers and body in the request editor's right
  sidebar. Select a set to restore it, use the check button to update it from
  the current editor, or delete it. Sets belong to the request and are copied
  when it is duplicated.
- Edit the HTTP method, query parameters, headers and optional raw text body.
  Parameter and header rows can be disabled without deleting them. Repeated
  query parameter names are supported and values are URL encoded.
- Start from search, read-document, structured-search and write-document examples.
- Send with **Send** or **Cmd/Ctrl+Enter** inside the workspace. Sending a request
  can modify server data according to its method and endpoint.
- Inspect status, elapsed time, size, response headers and pretty/raw JSON or text,
  including non-success responses. Copy response bodies to the clipboard.
  Responses retain the URL and environment used, even after switching environments.
- Switch the response area between Results, Logs and Split to inspect the same
  live log viewer available in Query, initially focused on the selected app-server port.

This first version stores request definitions in local browser storage, rather
than Bruno collection files. Responses stay in memory. Requests time out after
60 seconds, request bodies are limited to 5 MiB, and response previews to 10 MiB.

## Topology

Choose **Topology** to read a topology snapshot from the selected environment.
The left explorer groups app servers by the first token of their name (hyphen,
underscore or whitespace separated), then subdivides them by MarkLogic group.
Select an application, an app server, a database,
or the entire cluster. Database and forest relationships always use configured
IDs, including shared databases and arbitrarily named replicas.

- **Application map** shows app server ports, hosts, content/modules databases,
  security/schema/triggers dependencies, and forest placement by host and group.
- **Hosts & ports** groups hosts by their MarkLogic group, with their app servers,
  ports, database links and compact forest symbols in separate Content, Modules,
  Schemas, Triggers, Security and Other rows, based on configured usage.
- **Forest legend** maps each symbol to the forest name, database, host, primary
  or replica relationship and data directory, grouped by the same database types.
  Databases serving multiple roles appear in each applicable group. Solid symbols are primaries;
  dashed symbols are replicas; `S` marks shared-disk failover placement. Selecting
  a symbol highlights its family throughout the view.
- **Refresh** captures configuration again. A failed refresh retains the previous
  snapshot and displays the error. Switching environments discards that view until
  the new environment has loaded. The snapshot JSON can be inspected and copied.

Discovery makes one read-only `/v1/eval` request using the saved credentials and
[Admin API configuration](https://docs.marklogic.com/admin:get-configuration).
The account needs eval access and permission to read the cluster's administrative
objects; permission errors are reported in the view. The snapshot contains only
configuration fields used by Topology, without profile credentials. Replica pairs
come from [configured replica IDs](https://docs.marklogic.com/admin:forest-get-replicas).

This view describes configuration in the connected cluster. It does not show
live forest health, the active host after failover, external client connections,
or replication into other clusters. It also includes databases without app
servers and detached forests in the entire-cluster view.

## First version

- Loads the TUI's existing `config.toml`, including its saved active server,
  app server, database and query variables. Use **Connection** to add or edit profiles
  and their app-server endpoints.
- Existing passwords stay in the local configuration and are not sent to the
  frontend; enter a new password in **Connection** only when replacing one.
- Allows selecting an app server and typing a database name. **Connect** discovers
  databases through the Manage API; query execution can also run without discovery
  when the account does not have Manage API access.
- Opens the default query store or a folder chosen with the native folder picker.
  Saved TUI folders are also available. Supported files directly in the selected
  folder are included in the desktop explorer.
- Edits existing files and saves with Cmd/Ctrl+S. A save is rejected if the file's
  contents changed on disk after opening. Only supported query files within the
  selected folder can be opened or saved. The editor accepts files up to 8 MiB.
- Runs current editor contents with Cmd/Ctrl+Enter. JavaScript and XQuery execute
  through the shared client. Saved query variables and local XQuery import
  expansion are supported. SQL and SPARQL files can be edited and saved.
- Provides scratch queries for JavaScript and XQuery. Copy scratch contents to a
  file before closing; creating files and Save As are future work.
- Shows plain text/XML or formatted JSON results, 50 items per page. Results are
  rendered as text, including HTML returned by MarkLogic.
- Confirms before discarding unsaved changes on navigation or native window close.

Choose the server, app server and databases in the connection picker, then
select **OK** to apply them together. Cancel or dismiss the picker to discard
the pending choices. Apply changes before using **Connect** to refresh the
database list.

For forwarded ports, open **Connection**, select the profile and edit **Cluster
endpoints**. Enter the local Manage port for database discovery and support
status, and the local App Services port for Logs, Topology and raw Meters.
Manage defaults to 8002. If the cluster query port is blank, those views use
the selected app server. Admin defaults to 8001 and has a reachability test.
Each cluster endpoint can use HTTP or HTTPS independently of the app server.
Use **Test connection** beside an endpoint to check the draft before saving.
Manage and cluster query share the profile credentials and can use the
cluster authentication setting to override the app server authentication method.

The numbered buttons beside the connection picker switch to pinned environments.
Open the picker, select a server and app server, then choose **Pin selection**
and a slot from 1 to 4. Pins remember the content and modules databases and stay
in their assigned slots. The arrow button switches to the previous environment,
and switches back when clicked again.

Other desktop selections are session-local. The app reads the existing profile and
tracked-folder configuration; query saves write to the selected source file.

Database discovery times out after 15 seconds; query requests after 120 seconds.
A timed-out query may continue executing on MarkLogic. Query cancellation is not
implemented in this preview.

## Documents

The **Documents** tab appears first beside Queries and Logs. It uses the server,
app server and database selected in the shared connection menu. Use the database
selector in the document explorer to browse another discovered database without
changing the shared connection. The selector lists databases sharing the prefix
before the first hyphen in the selected database name. For example, `FS-content`
shows other `FS-*` databases. A name without a hyphen shows the selected database.

The left third contains a URI tree and collection sets. Expand paths to browse
their immediate children, with 100 entries per page and independent paging in
each branch. Paths come from the URI lexicon, so explicit directory documents
are not required. The database must have its URI lexicon enabled.

Hover over a folder to focus its branch or delete its documents. The focused
folder has an **Unfocus** action to return to the complete tree. Hover over a
document to delete that document. Folder deletion covers every document whose
URI begins with the folder path, including documents excluded by the current
collection filter. Deletions require confirmation and run in a single update
transaction.

Choose collections and combine them with **Any (OR)** or **All (AND)**. With no
collections selected, all documents are shown. Collection discovery supports
literal prefix searches and pages of 100; it requires the collection lexicon.
**Add URI** also accepts an exact collection URI without lexicon discovery.
Name and save collection sets to reuse them; sets are stored locally per server,
app server and database.

Select a document to view its XML, JSON or plain text in the right two thirds.
The read-only viewer includes syntax highlighting, line numbers, folding,
fold/unfold-all controls and optional line wrapping. XML and JSON are formatted
by default; select **Raw** to view the server's unindented serialization.
Collections remain visible
above the content. The **Metadata** view includes metadata values, permissions,
quality and the database update timestamp; **Properties** shows XML properties.
Unavailable metadata is reported separately from readable content. Binary content
is not displayed, and text content exceeding the 8 MiB viewer limit is omitted
while metadata remains available. Document requests time out after 30 seconds.

## Log grid

The **Logs** workspace uses a port × calendar-day × Error/Access/Request matrix.
It opens remembered local files immediately; **Discover** lists remote
files without downloading their contents.

- Each row is a port, with ROOT and TASK rows for the corresponding MarkLogic logs.
  Each day has narrow E, A and R subcolumns. Color shows complete, partial/stale,
  remote-only or empty files across the hosts.
- The seven-day grid stays visible while you read; **Files** or `\` hides or
  restores it. Click a cell to select a port/type/day across hosts. **V**, or the
  port label, selects that port and type across all days. **C**, or an E/A/R
  column header, selects that day and type across visible ports. A day header
  selects all types and ports for that date.
- Arrow keys and h/j/k/l move through the matrix. Page Up/Down changes the day
  while retaining port/type. Space or Shift-click selects multiple cells.
- The +/− mark beside a port cycles include, exclude and clear. The grid filter
  narrows ports by port number, log name or host. Older/Newer and the date picker
  move the seven-day window.
- Calendar selection filters records inside a physical file. Files spanning
  midnight can appear in multiple day columns. Existing TUI record indexes,
  partition manifests and the desktop index supply known historical dates;
  remote rotation numbers provide inventory date hints.
- Search, include/exclude, error-only filters and context operate on the selected
  grid scope. Host logs occupy full-width horizontal bands stacked vertically,
  each with a narrow activity strip on the same time axis. **Maximize** or **z**
  focuses the current host. Linked scrolling follows the leading host’s time.
- **Merge** or **m** combines the current port’s error and access logs through
  the same chronological merge iterator as the TUI. Row, column and day scopes
  also merge their selected sources. Request logs remain separately selectable.
- Click a host log or press Enter on the grid to focus its entries. **j/k** or
  up/down move the highlighted entry; **u/d** and Page Up/Down move by a screen,
  **g/G** jump to the first/last entry in the current filtered time window,
  loading the appropriate page, **h/l** scroll horizontally, and **H/L**
  change the leading host. **#** cycles the gutter through off, source-file
  record numbers and overall positions. Overall positions follow chronological
  order within the current filtered scope, across all hosts in merged view and
  within each host in split view. The number button and Options menu offer the
  same choices. Hover over an overall number to see its source-file record number.
  Host colors match across the host
  list, pane headings, activity strips and merged aliases. **v** opens or closes the selected entry's detail;
  in merged view it opens or closes the options panel. Expanded details stay open during
  Live refreshes; opening one pauses Follow so it stays in view. The detail wraps,
  formats valid JSON or XML after the log prefix, and its **Copy** button copies the
  displayed text. Invalid or mixed-content payloads retain their original form.
- **fi/fo**, or the **Filter in/out** buttons, open a movable, non-modal rule
  editor. Drag its header to move it; it becomes 75% transparent away from the
  pointer. Paste one term per line and choose **Add terms**, or **Apply** to add
  pending terms and close. No `-F` or manual delimiter is needed. Commas, pipes,
  whitespace and capitalization inside each term are preserved; automatic
  capitalization, correction and spellcheck are disabled. Ctrl+U clears the
  bulk-entry box; Ctrl/Cmd+Enter applies. Escape restores the opening rules.
- Each term has an enabled checkbox, editable text, field, match mode (contains,
  exact value or regex) and case mode (ignore, match or smart case). Fields are
  any field, record text, host, filename, port, HTTP method, level and log type
  (`ERR`, `ACC`, `REQ`). Method is extracted from the access request or request
  JSON's `method`/`httpMethod` when available. Missing methods never match a
  method rule. Regex uses Rust's regex syntax, including inline flags such as
  `(?i)`, without slash delimiters; invalid patterns show an error and prevent
  applying. Look-around and backreferences are not supported.
- Enabled keep rules accept **any** matching term; enabled drop rules remove
  **any** matching term and take priority. With no enabled keep terms, all records
  are eligible. Rules apply to entire records, counts, timelines and context,
  across pages. Enable/disable/remove all affects the current keep/drop tab.
  **fc** clears all rules and search, preserving the time window. A standalone
  **f** toggles following after the TUI's 700 ms command delay. The TUI's existing
  smart-case and `-F` syntax is unchanged.
- Saved lists contain both keep/drop rules, including field, matching options
  and disabled states. Save a new named list, update or rename it, load it to
  replace the current rules, append it, or delete it. Appending deduplicates
  identical rules. Lists persist in this desktop installation's local webview
  storage across restarts; they are independent of TUI presets. Cancel restores
  the opening rules, while explicit saved-list changes are retained.
- Select text in a log record and right-click to include or exclude that literal
  text with its original case. Right-click any record for exact **Keep/Drop**
  actions on its port, HTTP method (when present), host, level or log type.
- **t** and **T** set the window's start and end to the selected entry; **tt**
  centers a five-minute window and **U** undoes the last keyboard window change.
  A number before t/T moves that bound back by that many minutes; a number
  after t/T moves it forward. Ctrl+T opens the time controls.
- The viewer always shows earlier controls, the selected or last centered time,
  and later controls. Each side expands by 1, 2, 5, 10, 20, 50 or 100 minutes;
  **All** removes that side's limit. **Live** on the later row clears the end
  limit and follows current remote logs. These controls remain usable when no
  records match; the grid's selected days and content filters still apply.
- Server and app-server selection live in the toolbar’s compact server popover.
  Display options and time controls also open over the logs.
- Right-click an entry to hide earlier or later logs, center or adjust a time
  window, clear or undo it, or inspect the entry.
- **Download** (or **d** while focused on the grid) queues the selected files in full across enabled
  hosts; **Tail** refreshes their latest content. If needed, these actions
  discover remote files first. Both show
  progress and allow cancellation. The grid marks queued cells with Q and
  active downloads with a down arrow. **Live** refreshes selected current streams every
  five seconds while Logs is visible. Automatic live requests use `/v1/eval?orig=tui`, so they can be filtered from access logs. Each selected file produces a request; digest authentication adds a challenge request. A failed refresh stops live polling.

Both apps share collector scripts, host validation, record parsing, compact
formatting, chronological merging, gzip readers and partition readers. The
desktop reads committed TUI cache data and builds its own disk-backed record index. New desktop generations
live under the cache's `desktop/` directory. Earlier desktop generations are
retired after publication where possible; the TUI's source files are retained.

The first query of a changed source builds its index in the background. The
desktop session retains filtered record keys, counts and activity data while
paging, so jumping to the beginning or end does not repeat the text scan.
Existing log rows remain visible while a new filter is evaluated. View responses
are capped at 100 records per host (200 in merged mode) and approximately 4 MiB;
individual source lines over 4 MiB or multiline records over 16 MiB produce an explicit indexing error.
Grid selections and port marks currently last for the desktop session. TUI preset sharing and scheduled archival have not yet been exposed in the desktop interface.

### Log storage and archival

Open **Logs → Archive**, choose an existing folder on a mounted remote or external disk, and save the settings. Settings apply to the selected server's log cache and remote log directory. **Archive now** runs the process; it does not run on a schedule.

- By default, calendar days older than **7 days** are compressed with best gzip compression and moved directly to the archive disk. For two stages, keep compression at **7 days** and set the move age to **14 days**, retaining the intermediate days compressed locally. Boundary days and untimestamped records stay local; age is measured using the server's calendar date.
- Multi-day files are split without changing their original bytes, including continuation lines. Each compressed segment is checksum verified before the source cursor switches to the durable replacement. Failed or cancelled sources keep their originals; earlier completed sources remain archived.
- The process clears the desktop's rebuildable SQLite record index under a reader lock, reclaiming space without a large `VACUUM` temporary copy. Reading pauses afterwards. Select a day or **Read selected logs** to index only the selected days of newly partitioned sources. Recent days can be read while the archive disk is disconnected. Broad selections can rebuild a large index.
- Archived days remain selectable in **Files** and stream from compressed storage when their disk is mounted. Tail refreshes append new parts without expanding archived data back onto the local disk. Managed generations replaced by a full download remain discoverable as history.
- Archive files live under `<archive folder>/marklogic-logs/<cache identity>/`. Keep the whole directory, including `storage/*.gz`, `*.gz.index.json`, `*.parts`, and `*.recovery.json`. Recovery snapshots preserve discovery after source rotation or loss of local log metadata. Reconnect the same archive folder for the same server identity to discover those generations again. Ordinary gzip tools can also extract the raw segments.
- The archive folder must already exist and must be outside the cache. A missing destination fails before local data is retired. Earlier archives keep their original paths if you change the folder; retain and mount those disks too. This action does not remove remote MarkLogic logs or run against unrelated application caches.

## Checks

```sh
npm run build
npm test
cargo check -p marklogic-desktop
cargo test -p marklogic-desktop --lib
```

The Rust commands can run from either the repository root or `src-tauri`.
The core and TUI tests run with `cargo test` from the repository root. The core
inherits existing live-server tests that require a local MarkLogic instance with
the `data-platform-content` fixture database.

## Next steps

Add file creation and Save As, profile editing, document browsing and reports.
Add saved-list import/export, TUI preset sharing and desktop storage maintenance.
The report engine still uses `logs::visit_cached_error_logs` in the terminal app.

Keep frontend Tauri calls behind `src/api.ts` and `src/logs-api.ts`. A future
browser deployment could implement those interfaces using a Rust HTTP service.

## Fused query and module workspace

Files and downloaded modules share one explorer, editor and results pane in
**Queries**. The compact environment menu selects server, app server, content
database and modules database. Filename filtering preserves folder hierarchy.

Under **MODULES**, enter a URI in **Search modules** and select **Search** to find server URIs. This field also filters downloaded modules and is separate from the file filter. Download individual modules or select results for bulk download. Downloads
keep existing local edits. Open any downloaded module in the shared editor.

Unsynced modules have amber badges and a persistent **UNSYNCED MODULE** bar showing
the exact server, database and URI, with **Sync** and **Drop** icon actions. Sync is
available immediately: after destination confirmation it saves current edits and
pushes them. Compare is optional. Remote changes since checkout reject the push.
Drop asks for confirmation, downloads the current server copy, and discards local
edits. Sync errors retain the pending state. Save locally never clears that state.
Switching from an edited module to another file saves its working copy locally;
it stays pending until synced or dropped. Modules are library documents: their tabs show editing and sync controls, with no
Run action or results pane. Local query tabs retain normal execution and results.

Working copies share the TUI cache under the selected folder's
`.marklogic-tui/module-environments/`, separated by server, endpoint and user.
The module browser does not poll. App close and update restart protect unsaved edits.

### Editor tabs and local autosave

Queries and modules open in closable tabs. Switching tabs retains each tab's text,
module destination, comparison state and query results. Closing an edited file tab
saves it locally first; failed saves keep the tab open. Module tabs remain marked
unsynced after local saves. Sync remains an explicit confirmed action.

After two seconds without typing, changed file/module tabs save locally, including
background tabs. Writes are serialized per tab, preserve newer edits that arrive
while a write completes, and check the previous on-disk contents. Failed autosaves
remain dirty and report the error; the same text is not retried continuously.
Scratch drafts save in local webview storage and reopen after restarting the app.

The desktop restores its last selected server, app server, content database and modules database after restart. The numbered recent-environment buttons use their server profile colors.

Logs and Queries share the connection picker at the right of the top bar. Click outside it or press Escape to close it. The file sidebar defaults to
450 px, can be resized with its divider (drag or arrow keys; Home resets), and
remembers its width. Editor text uses a fixed 12 px font independent of UI scaling.

### Query revisions with OpenCode

Expand **OpenCode** beneath a JavaScript or XQuery editor. Workbench uses the
local OpenCode 2 background service and lists the text models available through
its configured providers. Choose a model, enter a prompt and select **Generate
revision**. OpenCode sends the prompt and the current editor text to the chosen
provider. The selected model is remembered per Workbench session.
Search models by name, identifier or provider. Star favorites to put them at the
top of the list. Favorites are shared between tabs in the current session and
restored when the session is reopened.

Review the proposed query, then select **Apply to editor** or **Discard
revision**. Each proposal stays with its originating tab. If you edit the
buffer while a revision is pending, generate a new one against the updated text.
Applied edits use the usual editor autosave. Running a query or syncing a module
continues to be a separate action in Workbench.

## CoRBi batch jobs

Open **CoRBi** to start immediately. Workbench creates a local jobs workspace and
a **preview-documents** job, which reports URIs from the selected database.
Use **New project** to create a project, then **New job** to add jobs. Switch between projects with the project selector and between jobs in the sidebar. Editing a job or script and switching to another saves the changes first. If saving fails, the editor stays open with your edits. Each job starts with
a collector and processor. **Collect URIs** edits document selection and
**Process documents** edits the operation performed for each URI. The generated
processor reports URIs in both dry and wet mode until you add a transformation.

Jobs use the shared top-bar connection picker. Manage profiles and credentials in
**Server**. Save edits with **Save** or Cmd/Ctrl+S, then use **Dry run**. Workbench
downloads and verifies CoRB 2.5.5 and XCC 11.0.3 on the first run and caches them
in its local configuration directory. Execution requires Java 11+ and an
XCC-capable app-server port. Existing projects can supply their jars in
`build/lib`.

**Open folder** opens an existing CoRBi data repository containing
`src/projects/<project>/*.job`. The last selected folder is remembered.
`CORBI_DATA_DIR` can also supply the startup folder. Repository `.env` and
`env/*.props` settings are ignored by Workbench. Put job-specific tuning such as
`THREAD-COUNT` in the .job file. Existing `permissions.json` rules use the
Workbench server profile name as the environment key.

**Run history** opens a report above a compact, tailed log in a 75/25 split.
Drag the divider or use its arrow keys to resize. Each pane can be enlarged and
restored. Reports support text and table views, delimiter selection, optional
headers, row filtering and column visibility. The log combines Java logging
headers with their messages, shows timestamps and highlights warnings and errors.
**Files** switches to the original artifact browser. Script folders are
collapsible. Rename controls on jobs, scripts and folders update job module paths
and preserve permission rules. Imports inside scripts retain their original text.

Reports preview the first 128 KiB. Logs preview the last 128 KiB.

**Run history** also shows earlier runs. After a successful
dry run, **Execute wet run** confirms the destination and reuses the saved options
and script snapshot. The collector and processor implement the dry-run flag and
URI limit. An active run can be stopped and continues when you switch tabs.
Closing Workbench stops its active run.

History reads the original `runs/<project>/<environment>/<id>/` layout. New runs
use the server profile name for the environment directory.

## Offline server information

After a successful read, Workbench saves the latest capture for that host and
login next to its configuration in `host-cache-v1`. Topology and the REST
Rewriter explorer show saved data while checking for updates. The connection
picker keeps database suggestions between launches. Use **Refresh** in a view
or **Connect** in the picker to retry. Offline and failed refresh messages show
when the displayed data was captured. The Logs workspace uses its existing log
archive and index.

**Meters** reads up to 16 native `*-raw.xml` documents from the selected meters
database. The database defaults to `Meters` and must have a URI lexicon and
readable performance metering data. **System status dump** captures the native
cluster support response with `detail=status-only`. Each view can copy the
native data for use in other tools. These captures require the appropriate
MarkLogic Management API or eval privileges. The cache contains server metadata
and diagnostics. The latest capture replaces the previous one after a successful
read.
