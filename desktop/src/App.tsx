import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeftRight, Braces, Check, ChevronLeft, ChevronRight, Circle, FileCode2, FolderOpen, Upload, RotateCcw, Columns2,
  LoaderCircle, Play, Plus, RefreshCw, Save, Search, SquareTerminal, Maximize2, Minimize2, X, Settings2, Files, Network, Gauge, Workflow, FileInput, ArrowRightLeft, ScrollText, Globe2, Star, Clock, FolderTree } from 'lucide-react';
import { api, errorMessage, type Connection, type Language, type QueryFile, type QueryFolder, type UriResult,
  type Workspace } from './api';
import { CorbiWorkspace } from './CorbiWorkspace';
import { LogsWorkspace } from './LogsWorkspace';
import { MlcpWorkspace } from './MlcpWorkspace';
import { DocumentsWorkspace } from './DocumentsWorkspace';
import { ExternalVariables } from './ExternalVariables';
import { QueryEditor } from './QueryEditor';
import { OpenCodePrompt } from './OpenCodePrompt';
import { ExplorerCount } from './ExplorerCount';
import { ConnectionSelector } from './ConnectionSelector';
import { activeEnvironmentKey, availableEnvironments, environmentColor, environmentStripeColors, readActiveEnvironment, readRecentEnvironments, readPinnedEnvironments, rememberEnvironment, sameEnvironment, savePinnedEnvironments, saveRecentEnvironments, type Environment } from './recent-environments';
import { ServerWorkspace } from './ServerWorkspace';
import { MetersWorkspace } from './MetersWorkspace';
import { useHostCapture } from './host-capture';
import { CaptureStatus } from './CaptureStatus';
import { TopologyWorkspace } from './TopologyWorkspace';
import { RestWorkspace } from './RestWorkspace';
import { createTab, editorStateKey, moduleTabId, queryVariableKey, restoreEditorState, saveEditorState, type EditorTab } from './editor-tabs';
import { SidebarResizeHandle } from './SidebarResizeHandle';
import { QueryTree, queryDragType } from './QueryTree';
import { SessionSelector, type SessionAction } from './SessionSelector';
import { defaultSessionId, queryRootKey, readSessionIndex, saveSessionIndex, sessionKey, SessionContext, useSessionState, type SessionIndex, type WorkbenchSession } from './workbench-sessions';
import { ModuleBrowser } from './ModulesWorkspace';
import { modulesApi, moduleLanguage, type ModuleContext } from './modules-api';
import { delimitedRows, prettyResults, type ResultFormat } from './result-formats';
import { formatXml } from './log-detail';

const starters: Record<Language, string> = {
  javascript: '// Your workspace, connected to MarkLogic.\n// Run with ⌘ Enter or Ctrl Enter.\n\nxdmp.databaseName(xdmp.database());\n',
  xquery: 'xquery version "1.0-ml";\n\nxdmp:database-name(xdmp:database())\n',
  text: '',
};
function profileLogPort(endpoint:string):string {
  try { const url=new URL(endpoint); return url.port||(url.protocol==='https:'?'443':'80'); } catch { return '----'; }
}
const PAGE_SIZE = 50;
type FocusEntry = {path:string; kind:'file'|'folder'};
function readFocus(key: string):Record<string,FocusEntry[]> {
  try { const value:unknown=JSON.parse(localStorage.getItem(key)??'{}');
    if (!value || typeof value!=='object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, entries])=>Array.isArray(entries)).map(([root,entries])=>[root,(entries as unknown[]).filter((entry):entry is FocusEntry=>Boolean(entry && typeof entry==='object' && typeof (entry as FocusEntry).path==='string' && ((entry as FocusEntry).kind==='file'||(entry as FocusEntry).kind==='folder')))]));
  } catch { return {}; }
}
interface RecentEntry {id:string;label:string;kind:'query'|'module';path?:string;root?:string;context?:ModuleContext;viewedAt:number}
function readRecent(key: string):RecentEntry[]{try{const value=JSON.parse(localStorage.getItem(key)??'[]') as RecentEntry[];return Array.isArray(value)?value.filter(item=>item&&typeof item.id==='string'&&typeof item.viewedAt==='number'&&Date.now()-item.viewedAt<24*60*60*1000):[];}catch{return[];}}
function languageFromPath(path:string):Language{return path.endsWith('.xqy')||path.endsWith('.xquery')?'xquery':path.endsWith('.sjs')||path.endsWith('.js')?'javascript':'text';}

export default function App() {
  const [index, setIndex] = useState(readSessionIndex);
  const [focusSelector, setFocusSelector] = useState(false);
  const failedKeys = useRef(new Set<string>());
  const [saveError, setSaveError] = useState(false);
  const hasSaveError = useCallback(() => failedKeys.current.size > 0, []);
  const reportStorage = useCallback((key: string, failed: boolean) => {
    const keys = failedKeys.current;
    const hadError = keys.size > 0;
    if (failed) keys.add(key);
    else keys.delete(key);
    const hasError = keys.size > 0;
    if (hadError !== hasError) setSaveError(hasError);
  }, []);
  const session = index.sessions.find(item => item.id === index.activeId)!;
  const storage = useMemo(() => ({ session, reportStorage }), [session, reportStorage]);
  function changeIndex(next: SessionIndex) {
    saveSessionIndex(next);
    if (next.activeId !== index.activeId) setFocusSelector(true);
    setIndex(next);
  }
  return <SessionContext.Provider value={storage}>
    <Workbench key={session.id} session={session} sessions={index.sessions} focusSelector={focusSelector} changeIndex={changeIndex}
      reportStorage={reportStorage} hasSaveError={hasSaveError} />
    {saveError && <div className="session-save-error" role="alert">Some session changes could not be saved to this device.</div>}
  </SessionContext.Provider>;
}

function Workbench({ session, sessions, focusSelector, changeIndex, reportStorage, hasSaveError }: {
  session: WorkbenchSession;
  sessions: WorkbenchSession[];
  focusSelector: boolean;
  changeIndex: (next: SessionIndex) => void;
  reportStorage: (key: string, failed: boolean) => void;
  hasSaveError: () => boolean;
}) {
  const editorKey = sessionKey(session.id, editorStateKey);
  const rootKey = sessionKey(session.id, queryRootKey);
  const focusKey = sessionKey(session.id, 'workbench.query-focus.v1');
  const recentKey = sessionKey(session.id, 'workbench.recent-files.v1');
  const environmentKey = sessionKey(session.id, activeEnvironmentKey);
  const [switching, setSwitching] = useState(false);
  function newTab(id: string, source: string, file: QueryFile | null = null, language: Language = 'javascript') {
    return createTab(id, source, file, language, session.id);
  }
  const [buildInfo,setBuildInfo]=useState<{build:string;executable:string}|null>(null);
  useEffect(()=>{void api.buildInfo().then(setBuildInfo).catch(()=>{});},[]);
  const [screen, setScreen] = useSessionState<'documents' | 'query' | 'rest' | 'logs' | 'server' | 'corbi' | 'topology' | 'meters' | 'mlcp' | 'flux'>('screen', 'query');
  const [sidebarTab, setSidebarTab] = useSessionState<'query' | 'modules' | 'recent' | 'favorites'>('query.explorer', 'query');
  const [recent,setRecent]=useState<RecentEntry[]>(()=>readRecent(recentKey));
  const [scratchName,setScratchName]=useState('');
  const [showScratchSave,setShowScratchSave]=useState(false);
  const [createTarget,setCreateTarget]=useState<string|null>(null);
  const [createName,setCreateName]=useState('');
  const [createLanguage,setCreateLanguage]=useState<'xquery'|'javascript'>('xquery');
  const [renameTarget,setRenameTarget]=useState<string|null>(null);
  const [renameName,setRenameName]=useState('');
  const [corbiDirty, setCorbiDirty] = useState(false);
  const [mlcpBusy, setMlcpBusy] = useState(false);
  const [serverDirty,setServerDirty]=useState(false);
  const [restDirty,setRestDirty]=useState(false);
  const [documentsDirty,setDocumentsDirty]=useState(false);
  const [serverRevision,setServerRevision]=useState(0);
  const [serverSaving,setServerSaving]=useState(false);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [folder, setFolder] = useState<QueryFolder | null>(null);
  const [serverName, setServerName] = useState('');
  const [appServer, setAppServer] = useState('');
  const [database, setDatabase] = useState('Documents');
  const [tabs,setTabs]=useState<EditorTab[]>(()=>[createTab('scratch-1', starters.javascript, null, 'javascript', session.id)]);
  const [activeTabId,setActiveTabId]=useState(()=>tabs[0]?.id??'scratch-1');
  const [draggedTabId,setDraggedTabId]=useState<string|null>(null);
  const [tabDrop,setTabDrop]=useState<{id:string;position:'before'|'after'}|null>(null);
  const tabsRef=useRef(tabs);tabsRef.current=tabs;
  const activeTab=tabs.find((tab)=>tab.id===activeTabId)??tabs[0];
  const {file,language,source,savedSource,moduleContext,moduleOriginal,modulePending,compare,result,resultContext,resultConnection,page}=activeTab;
  const selectedTabId=activeTab.id;
  const {setLanguage,setSource,setSavedSource,setModuleOriginal,setModulePending,setCompare,setResult,setResultContext,setResultConnection,setPage}=useMemo(()=>{
    function setter<K extends keyof EditorTab>(key:K):Dispatch<SetStateAction<EditorTab[K]>> {
      return (value)=>setTabs((old)=>old.map((tab)=>tab.id===selectedTabId?{...tab,[key]:typeof value==='function'?(value as (current:EditorTab[K])=>EditorTab[K])(tab[key]):value}:tab));
    }
    return {setLanguage:setter('language'),setSource:setter('source'),setSavedSource:setter('savedSource'),setModuleOriginal:setter('moduleOriginal'),setModulePending:setter('modulePending'),setCompare:setter('compare'),setResult:setter('result'),setResultContext:setter('resultContext'),setResultConnection:setter('resultConnection'),setPage:setter('page')};
  },[selectedTabId]);
  const [openCodeModel, setOpenCodeModel] = useSessionState('query.openCodeModel', '');
  const [favoriteModules, setFavoriteModules] = useSessionState<ModuleContext[]>('query.favoriteModules', []);
  const [favoriteModels, setFavoriteModels] = useSessionState<string[]>('query.openCodeFavorites', []);
  const applyOpenCodeRevision = useCallback((id: string, { original, language, replacement }: {
    original: string; language: Language; replacement: string;
  }) => setTabs(old => old.map(tab => tab.id === id && tab.source === original && tab.language === language
    ? { ...tab, source: replacement } : tab)), []);
  const [sidebarWidth,setSidebarWidth]=useSessionState('query.sidebarWidth', ()=>{try{return session.id === defaultSessionId && Number(localStorage.getItem('workbench.sidebar-width')) || 450;}catch{return 450;}});
  function resizeSidebar(value:number){setSidebarWidth(Math.max(240,Math.min(value,900,window.innerWidth-380)));}
  useEffect(()=>{const fit=()=>resizeSidebar(sidebarWidth);fit();window.addEventListener('resize',fit);return()=>window.removeEventListener('resize',fit);},[sidebarWidth]);
  const [filter, setFilter] = useSessionState('query.filter', '');
  const [focusByRoot,setFocusByRoot]=useState(() => readFocus(focusKey));
  const focusEntries=folder ? focusByRoot[folder.root]??[] : [];
  function updateFocus(entries:FocusEntry[]) {
    if(!folder)return;
    setFocusByRoot(old => ({ ...old, [folder.root]: entries }));
  }
  function toggleFocus(path:string,kind:FocusEntry['kind']) {
    if(!focusEntries.some(entry=>entry.path===path&&entry.kind===kind))updateFocus([...focusEntries,{path,kind}]);
  }
  function toggleFavoriteModule(context:ModuleContext) {
    setFavoriteModules(current => current.some(item => moduleTabId(item) === moduleTabId(context))
      ? current.filter(item => moduleTabId(item) !== moduleTabId(context)) : [...current, context]);
  }
  const [busy, setBusy] = useState('');
  const [running, setRunning] = useState(false);
  const [modulesDatabase, setModulesDatabase] = useState('Modules');
  const [recentEnvironments, setRecentEnvironments] = useState<Environment[]>(() => readRecentEnvironments(session.id));
  const [pinnedEnvironments, setPinnedEnvironments] = useState<(Environment | null)[]>(() => readPinnedEnvironments(session.id, readRecentEnvironments(session.id)));
  const [moduleRevision, setModuleRevision] = useState(0);
  const [moduleBusy, setModuleBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('Ready when you are');
  const [outputMode,setOutputMode]=useSessionState<'results'|'logs'|'split'>('query.output', 'results');
  const [queryLogsOpened,setQueryLogsOpened]=useState(outputMode !== 'results');
  const [resultFormat,setResultFormat]=useSessionState<ResultFormat>('query.format', 'json');
  const [resultHeight,setResultHeight]=useSessionState('query.resultHeight', ()=>{try{return session.id === defaultSessionId && Number(localStorage.getItem('workbench.result-height')) || 240;}catch{return 240;}});
  const [resultExpanded,setResultExpanded]=useSessionState('query.resultExpanded', false);
  const resultDrag=useRef<{y:number;height:number}|null>(null);
  useEffect(()=>{if(!resultExpanded)return;const escape=(event:KeyboardEvent)=>{if(event.target instanceof HTMLElement&&event.target.closest('.logs-workspace'))return;if(event.key==='Escape'){event.preventDefault();setResultExpanded(false);}};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[resultExpanded]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [updateMessage, setUpdateMessage] = useState('');
  const [updateProgress, setUpdateProgress] = useState('');
  const busyRef = useRef(false);
  const dirty = source !== savedSource;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = corbiDirty || serverDirty || restDirty || documentsDirty || tabs.some((tab)=>tab.source!==tab.savedSource);
  const locked = Boolean(busy) || loading || running || moduleBusy || switching;
  const server = workspace?.servers.find((s) => s.name === serverName);
  const queryLogPort=server?.appServers.find(endpoint=>endpoint.name===appServer)?.port.toString()??profileLogPort(server?.endpoint??'');
  const connection: Connection = useMemo(() => ({ server: serverName, appServer: appServer || null, database }), [serverName, appServer, database]);
  const databaseCatalog = useHostCapture(true, connection, api.listDatabases, String(serverRevision), false);
  const connected = Boolean(databaseCatalog.capture && !databaseCatalog.fromCache && !databaseCatalog.error);
  const availableRecent = availableEnvironments(recentEnvironments, workspace?.servers ?? [], connection);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const next = await api.loadWorkspace();
        if (!active) return;
        setWorkspace(next);
        const restored = readActiveEnvironment(next.servers, session.id);
        const selected = next.servers.find((s) => s.name === (restored?.server ?? next.activeServer)) ?? next.servers[0];
        setServerName(selected?.name ?? '');
        const endpoint = selected?.appServers.find((s) => s.name === (restored?.appServer ?? next.activeAppServer));
        setAppServer(restored ? restored.appServer ?? '' : endpoint?.name ?? '');
        setModulesDatabase(restored?.modulesDatabase ?? endpoint?.modules_database ?? 'Modules');
        setDatabase(restored?.database ?? next.activeDatabase ?? endpoint?.content_database ?? 'Documents');
        let savedRoot: string | null = null;
        try { savedRoot = localStorage.getItem(rootKey); } catch { /* Use the Workbench folder. */ }
        let files: QueryFolder | null = null;
        try { files = await api.queryFolder(savedRoot || next.queryRoot); }
        catch (e) {
          if (!active) return;
          setError(`Could not reopen the query folder: ${errorMessage(e)}`);
          if (savedRoot && savedRoot !== next.queryRoot) files = await api.queryFolder(next.queryRoot).catch(() => null);
        }
        if (!active) return;
        setFolder(files);
        const restoredTabs = await restoreEditorState(session.id, starters.javascript, Boolean(files && (!savedRoot || files.root === savedRoot)));
        if (!active) return;
        tabsRef.current = restoredTabs.tabs;
        setTabs(restoredTabs.tabs);
        setActiveTabId(restoredTabs.activeId);
        if (restoredTabs.missing.length) setNotice(`Could not reopen ${restoredTabs.missing.join(', ')}. Unsaved text was recovered in scratch tabs when available.`);
      } catch (e) { if (active) setError(errorMessage(e)); }
      finally { if (active) setLoading(false); }
    }
    void initialize();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void api.protectClose(() => dirtyRef.current || hasSaveError()).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch((e) => setError(errorMessage(e)));
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    function protectEdits(event: BeforeUnloadEvent) {
      if (dirtyRef.current || hasSaveError()) { event.preventDefault(); event.returnValue = ''; }
    }
    window.addEventListener('beforeunload', protectEdits);
    return () => window.removeEventListener('beforeunload', protectEdits);
  }, [hasSaveError]);

  const writeSessionValue = useCallback((key: string, value: string) => {
    try {
      if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
      reportStorage(key, false);
    } catch { reportStorage(key, true); }
  }, [reportStorage]);

  function persistEditors() {
    try {
      saveEditorState(editorKey, tabsRef.current, activeTabId || tabsRef.current[0].id);
      reportStorage(editorKey, false);
    } catch { reportStorage(editorKey, true); }
  }

  useLayoutEffect(() => {
    if (!loading && workspace) persistEditors();
  }, [loading, workspace, tabs, activeTabId]);
  useLayoutEffect(() => {
    if (folder?.root) writeSessionValue(rootKey, folder.root);
  }, [folder?.root, rootKey, writeSessionValue]);
  useLayoutEffect(() => { writeSessionValue(focusKey, JSON.stringify(focusByRoot)); }, [focusByRoot, focusKey, writeSessionValue]);
  useLayoutEffect(() => { writeSessionValue(recentKey, JSON.stringify(recent)); }, [recent, recentKey, writeSessionValue]);
  useLayoutEffect(() => {
    if (!loading && server) writeSessionValue(environmentKey, JSON.stringify({ ...connection, modulesDatabase }));
  }, [loading, server, environmentKey, connection, modulesDatabase, writeSessionValue]);

  async function task(label: string, operation: () => Promise<void>) {
    if (busyRef.current || switching) return;
    busyRef.current = true;
    setBusy(label);
    setError('');
    try { await operation(); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(''); busyRef.current = false; }
  }

  const saving=useRef(new Map<string,Promise<void>>());
  async function saveTab(id:string):Promise<void> {
    const ongoing=saving.current.get(id);
    if(ongoing){await ongoing;return saveTab(id);}
    const tab=tabsRef.current.find((item)=>item.id===id);
    if(!tab||tab.source===tab.savedSource)return;
    const write=(async()=>{
      if(tab.moduleContext)await modulesApi.save(tab.moduleContext,tab.source,tab.savedSource);
      else if(tab.file)await api.saveQuery(tab.file.path,tab.source,tab.savedSource);
      tabsRef.current=tabsRef.current.map((item)=>item.id===id?{...item,savedSource:tab.source,modulePending:tab.moduleContext?true:item.modulePending}:item);
      setTabs((old)=>old.map((item)=>item.id===id?{...item,savedSource:tab.source,modulePending:tab.moduleContext?true:item.modulePending}:item));
      if(tab.moduleContext)setModuleRevision((n)=>n+1);
      setNotice('Saved locally');
    })();
    saving.current.set(id,write);
    try{await write;}finally{saving.current.delete(id);}
  }
  async function saveScratch(){
    const tab=tabsRef.current.find(item=>item.id===activeTab.id);if(!tab||tab.file||!folder)return;
    await task('Saving query',async()=>{
      const saved=await api.saveScratchQuery(scratchName,tab.source,tab.language);
      const next={...tab,file:saved,savedSource:tab.source};
      tabsRef.current=tabsRef.current.map(item=>item.id===tab.id?next:item);
      setTabs(old=>old.map(item=>item.id===tab.id?next:item));
      rememberRecent({id:`file:${folder.root}:${saved.path}`,label:saved.path,kind:'query',path:saved.path,root:folder.root,viewedAt:Date.now()});
      setShowScratchSave(false);setScratchName('');setNotice('Saved query');
      const refreshed=await api.queryFolder(folder.root);setFolder(refreshed);
    });
  }
  const autosave=useRef(new Map<string,{source:string;timer:ReturnType<typeof setTimeout>}>());
  const failedAutosave=useRef(new Map<string,string>());
  useEffect(()=>{
    const wanted=new Set<string>();
    for(const tab of tabs){
      if(loading||switching||tab.source===tab.savedSource||saving.current.has(tab.id)||failedAutosave.current.get(tab.id)===tab.source)continue;
      wanted.add(tab.id);
      if(autosave.current.get(tab.id)?.source===tab.source)continue;
      const old=autosave.current.get(tab.id);if(old)clearTimeout(old.timer);
      const timer=setTimeout(()=>{autosave.current.delete(tab.id);void saveTab(tab.id).catch((e)=>{failedAutosave.current.set(tab.id,tab.source);setError(`Autosave failed for ${tab.file?.path??'Scratch draft'}: ${errorMessage(e)}`);});},2000);
      autosave.current.set(tab.id,{source:tab.source,timer});
    }
    for(const [id,pending] of autosave.current)if(!wanted.has(id)){clearTimeout(pending.timer);autosave.current.delete(id);}
  },[tabs, loading, switching]);
  useEffect(()=>()=>{for(const pending of autosave.current.values())clearTimeout(pending.timer);},[]);

  async function changeSession(action: SessionAction): Promise<string | undefined> {
    const name = action.kind === 'open' ? undefined : action.name.trim();
    if (name && sessions.some(item => item.id !== (action.kind === 'rename' ? session.id : '') && item.name.toLowerCase() === name.toLowerCase())) {
      return 'A session with that name already exists.';
    }
    if (action.kind === 'rename') {
      try { changeIndex({ activeId: session.id, sessions: sessions.map(item => item.id === session.id ? { ...item, name: action.name.trim() } : item) }); }
      catch { return 'Could not save the session name.'; }
      return;
    }
    const target = action.kind === 'create' ? { id: crypto.randomUUID(), name: action.name.trim() } :
      sessions.find(item => item.id === action.id);
    if (!target || target.id === session.id) return;
    if (locked || busyRef.current || serverSaving || updating || mlcpBusy) return 'Wait for the current workspace operation to finish.';
    setSwitching(true);
    try {
      if ((serverDirty || documentsDirty) && !await api.discardChanges()) return 'Save your changes before switching sessions.';
      // Native query operations share a selected folder. Drain writes before changing it.
      for (const pending of autosave.current.values()) clearTimeout(pending.timer);
      autosave.current.clear();
      await Promise.allSettled(saving.current.values());
      if (workspace) persistEditors();
      if (hasSaveError() || restDirty) return 'Some edits could not be saved. Free device storage and try again.';
      if (action.kind === 'create') {
        if (server) localStorage.setItem(sessionKey(target.id, activeEnvironmentKey), JSON.stringify({ ...connection, modulesDatabase }));
        if (folder) localStorage.setItem(sessionKey(target.id, queryRootKey), folder.root);
      }
      changeIndex({ activeId: target.id, sessions: [target, ...sessions.filter(item => item.id !== target.id)] });
    } catch {
      return 'Could not save the session switch to this device.';
    } finally { setSwitching(false); }
  }
  function addTab(tab:EditorTab){setTabs((old)=>[...old,tab]);setActiveTabId(tab.id);}
  function moveTab(targetId:string,position:'before'|'after'){
    const sourceId=draggedTabId;
    if(!sourceId||sourceId===targetId){setDraggedTabId(null);setTabDrop(null);return;}
    const next=[...tabsRef.current];
    const sourceIndex=next.findIndex((tab)=>tab.id===sourceId);
    if(sourceIndex<0){setDraggedTabId(null);setTabDrop(null);return;}
    const [source]=next.splice(sourceIndex,1);
    const targetIndex=next.findIndex((tab)=>tab.id===targetId);
    if(targetIndex<0){next.splice(sourceIndex,0,source);}else next.splice(targetIndex+(position==='after'?1:0),0,source);
    tabsRef.current=next;setTabs(next);
    setDraggedTabId(null);setTabDrop(null);
  }
  async function closeTab(id:string){
    if(busyRef.current||running)return;
    try{
      const tab=tabsRef.current.find((item)=>item.id===id);if(!tab)return;
      if(tab.source!==tab.savedSource){if(tab.file)await saveTab(id);else if(!await api.discardChanges())return;}
      setTabs((old)=>{const remaining=old.filter((item)=>item.id!==id);return remaining.length?remaining:[newTab(crypto.randomUUID(),starters.javascript)];});
      if(activeTabId===id){const remaining=tabsRef.current.filter((item)=>item.id!==id);setActiveTabId(remaining.at(-1)?.id??'');}
    }catch(e){setError(errorMessage(e));}
  }
  async function openFile(next:QueryFile){
    const id=`file:${folder?.root}:${next.path}`;
    if(folder)rememberRecent({id,label:next.path,kind:'query',path:next.path,root:folder.root,viewedAt:Date.now()});
    const open=tabsRef.current.find(tab=>!tab.moduleContext&&tab.file?.path===next.path);if(open){setActiveTabId(open.id);return;}
    await task('Opening query',async()=>{const contents=await api.openQuery(next.path);addTab(newTab(id,contents,next,next.language));});
  }
  function beginCreate(directory:string) {
    setError('');setCreateTarget(directory);setCreateName(directory ? `${directory}/` : '');setCreateLanguage('xquery');
  }
  async function createQuery() {
    if(createTarget===null||!folder||!createName.trim()||createName.trim().endsWith('/'))return;
    await task('Creating query',async()=>{
      const saved=await api.saveScratchQuery(createName,'',createLanguage);
      const root=folder.root;
      setCreateTarget(null);
      addTab(newTab(`file:${root}:${saved.path}`,'',saved,saved.language));
      rememberRecent({id:`file:${root}:${saved.path}`,label:saved.path,kind:'query',path:saved.path,root,viewedAt:Date.now()});
      setNotice('Created query');setFolder(await api.queryFolder(root));
    });
  }
  async function renameQuery(){
    if(!renameTarget||!folder||!renameName.trim())return;
    const oldPath=renameTarget, root=folder.root;
    await task('Renaming query',async()=>{
      const tab=tabsRef.current.find(item=>!item.moduleContext&&item.file?.path===oldPath);
      if(tab){const pending=autosave.current.get(tab.id);if(pending){clearTimeout(pending.timer);autosave.current.delete(tab.id);}await saveTab(tab.id);}
      const current=tab?tabsRef.current.find(item=>item.id===tab.id):undefined;
      const saved=await api.renameQuery(oldPath,renameName,current?.savedSource??null);
      updateFocus(focusEntries.map(entry=>entry.kind==='file'&&entry.path===oldPath?{...entry,path:saved.path}:entry));
      if(tab){tabsRef.current=tabsRef.current.map(item=>item.id===tab.id?{...item,file:saved,language:saved.language}:item);setTabs(old=>old.map(item=>item.id===tab.id?{...item,file:saved,language:saved.language}:item));}
      setRecent(old => old.map(item => item.kind==='query' && item.root===root && item.path===oldPath ? {...item,id:`file:${root}:${saved.path}`,path:saved.path,label:saved.path} : item));
      setRenameTarget(null);setFolder(await api.queryFolder(root));setNotice('Query renamed');
    });
  }
  async function deleteQuery(path:string){
    if(!folder||!await api.confirmDeleteQuery(path))return;
    await task('Deleting query',async()=>{
      const tab=tabsRef.current.find(item=>!item.moduleContext&&item.file?.path===path);
      if(tab){const pending=autosave.current.get(tab.id);if(pending){clearTimeout(pending.timer);autosave.current.delete(tab.id);}await saving.current.get(tab.id);}
      const current=tab?tabsRef.current.find(item=>item.id===tab.id):undefined;
      await api.deleteQuery(path,current?.savedSource??null);
      updateFocus(focusEntries.filter(entry=>entry.kind!=='file'||entry.path!==path));
      if(tab){const remaining=tabsRef.current.filter(item=>item.id!==tab.id);const next=remaining.length?remaining:[newTab(crypto.randomUUID(),starters.javascript)];tabsRef.current=next;setTabs(next);if(activeTabId===tab.id)setActiveTabId(next[next.length-1].id);}
      setRecent(old => old.filter(item => !(item.kind==='query' && item.root===folder.root && item.path===path)));
      setFolder(await api.queryFolder(folder.root));setNotice('Query deleted');
    });
  }
  async function changeFolder(root?:string){
    await task('Opening folder',async()=>{
      // Backend file access is rooted in the selected folder; finish edits before switching it.
      for(const tab of tabsRef.current)if(tab.file&&tab.source!==tab.savedSource)await saveTab(tab.id);
      if(tabsRef.current.some((tab)=>!tab.file&&tab.source!==tab.savedSource)&&!await api.discardChanges())return;
      const selected=root??await api.chooseFolder();if(typeof selected!=='string')return;
      const next=await api.queryFolder(selected);setFolder(next);setFilter('');
      const tab=newTab(crypto.randomUUID(),starters.javascript);setTabs([tab]);setActiveTabId(tab.id);
    });
  }
  async function openModule(context:ModuleContext,pending:boolean){
    rememberRecent({id:`recent:${moduleTabId(context)}`,label:context.uri,kind:'module',context,viewedAt:Date.now()});
    const id=moduleTabId(context);
    if(tabsRef.current.some((tab)=>tab.id===id)){setActiveTabId(id);return;}
    await task('Opening module',async()=>{
      const content=await modulesApi.open(context);
      addTab({...newTab(id,content.content,{path:context.uri,language:moduleLanguage(context.uri)},moduleLanguage(context.uri)),moduleContext:context,moduleOriginal:content.original,modulePending:pending || content.content!==content.original});
    });
  }
  function rememberRecent(entry: RecentEntry) {
    setRecent(old => [entry, ...old.filter(item => item.id !== entry.id)].filter(item => Date.now() - item.viewedAt < 24 * 60 * 60 * 1000).slice(0, 100));
  }
  async function openRecent(entry: RecentEntry) {
    if (entry.kind === 'module' && entry.context) {
      await openModule(entry.context, false);
      setScreen('query');
      return;
    }
    if (entry.kind !== 'query' || !entry.path || !entry.root) return;
    const { path, root } = entry;
    if (folder?.root === root) {
      await openFile(folder.files.find(item => item.path === path) ?? { path, language: languageFromPath(path) });
      return;
    }
    await task('Opening query', async () => {
      for (const tab of tabsRef.current) if (tab.file && !tab.moduleContext) await saveTab(tab.id);
      const next = await api.queryFolder(root);
      setFolder(next);
      // File tabs are relative to the selected folder.
      const remaining = tabsRef.current.filter(tab => !tab.file || tab.moduleContext);
      setTabs(remaining.length ? remaining : [newTab(crypto.randomUUID(), starters.javascript)]);
      const contents = await api.openQuery(path);
      const metadata = next.files.find(item => item.path === path) ?? { path, language: languageFromPath(path) };
      addTab(newTab(`file:${root}:${path}`, contents, metadata, metadata.language));
      rememberRecent({ ...entry, viewedAt: Date.now() });
      setScreen('query');
    });
  }
  async function syncModule() {
    if (!moduleContext || locked) return;
    await task('Syncing module', async()=>{
      if (!await modulesApi.confirmPush(moduleContext)) return;
      await saveTab(activeTab.id);
      await modulesApi.push(moduleContext,source);
      setModuleOriginal(source); setModulePending(false); setModuleRevision((n)=>n+1); setNotice('Module synced to server');
    });
  }
  async function dropModule() {
    if (!moduleContext || locked) return;
    await task('Restoring server copy',async()=>{
      if (!await modulesApi.confirmDrop(moduleContext)) return;
      const pending=autosave.current.get(activeTab.id);if(pending){clearTimeout(pending.timer);autosave.current.delete(activeTab.id);}
      await saving.current.get(activeTab.id);
      const latest=tabsRef.current.find((tab)=>tab.id===activeTab.id)!;
      const remote=await modulesApi.drop(moduleContext,latest.savedSource);
      setSource(remote.content);setSavedSource(remote.content);setModuleOriginal(remote.original);setModulePending(false);setCompare(false);setModuleRevision((n)=>n+1);setNotice('Local module edits dropped; server copy restored');
    });
  }
  async function save(){if(locked)return;if(!file){if(folder)setShowScratchSave(true);return;}if(!dirty)return;await task('Saving query',()=>saveTab(activeTab.id));}

  async function run() {
    if (moduleContext || !server || !source.trim() || language === 'text' || locked || busyRef.current) return;
    busyRef.current = true; setRunning(true); setError(''); setResult(null); setPage(0);
    const context = `${serverName} / ${database} · ${file?.path ?? 'Scratch query'}`;
    setResultContext(context);
    setResultConnection({...connection});
    try {
      const values = activeTab.variableValues;
      const next = values && Object.keys(values).length
        ? await api.executeQuery(connection, source, language, file?.path ?? null, values)
        : await api.executeQuery(connection, source, language, file?.path ?? null);
      setResult(next); setNotice(`Completed · ${next.items.length} result${next.items.length === 1 ? '' : 's'}`);
    } catch (e) { setError(errorMessage(e)); setNotice('Query failed'); }
    finally { setRunning(false); busyRef.current = false; }
  }

  const actions = useRef({ run, save });
  actions.current = { run, save };
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (screen !== 'query' || !(event.metaKey || event.ctrlKey)) return;
      if (event.key === 'Enter') { event.preventDefault(); void actions.current.run(); }
      if (event.key.toLowerCase() === 's') { event.preventDefault(); void actions.current.save(); }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [screen]);

  function switchEnvironment(next: Environment) {
    const same = sameEnvironment(connection, next);
    if (same && connection.database === next.database && modulesDatabase === next.modulesDatabase) return;
    if (!same && connection.server) {
      const recent = rememberEnvironment(recentEnvironments, { ...connection, modulesDatabase }, next);
      setRecentEnvironments(recent);
      saveRecentEnvironments(recent, session.id);
    }
    setServerName(next.server); setAppServer(next.appServer ?? '');
    setDatabase(next.database); setModulesDatabase(next.modulesDatabase);
  }
  function pinEnvironment(slot: number, environment: Environment) {
    const next = [...pinnedEnvironments];
    next[slot] = environment;
    setPinnedEnvironments(next);
    savePinnedEnvironments(next, session.id);
  }
  function selectServer(name: string) {
    switchEnvironment({ server: name, appServer: null, database: 'Documents', modulesDatabase: 'Modules' });
  }

  function selectAppServer(name: string) {
    const endpoint = server?.appServers.find((s) => s.name === name);
    switchEnvironment({ server: serverName, appServer: name || null, database: endpoint?.content_database ?? 'Documents', modulesDatabase: endpoint?.modules_database ?? 'Modules' });
  }

  const visibleModule = moduleContext && moduleContext.connection.server===connection.server && moduleContext.connection.appServer===connection.appServer && moduleContext.database===modulesDatabase;
  const files = folder?.files.filter((item) => item.path.toLowerCase().includes(filter.toLowerCase())) ?? [];
  const pageCount = Math.max(1, Math.ceil((result?.items.length ?? 0) / PAGE_SIZE));

  async function updateApp() {
    setUpdating(true);
    try {
      if (!updateReady) {
        setUpdateMessage('Building the app from this checkout…');
        setUpdateProgress('Starting build…');
        await api.updateApp(setUpdateProgress);
        setUpdateProgress('');
        setUpdateReady(true);
      }
      if (dirtyRef.current && !await api.discardChanges()) {
        setUpdateMessage(corbiDirty ? 'Update installed. Save your CoRBi edits, then select Restart updated app.' : 'Update installed. Save your query, then select Restart updated app.');
        return;
      }
      setUpdateMessage('Starting the updated app…');
      await api.restartUpdatedApp();
    } catch (error) { setUpdateProgress(''); setUpdateMessage(`Update failed: ${errorMessage(error)}`); }
    finally { setUpdating(false); }
  }

  const stripeColors = server ? environmentStripeColors(server) : null;
  const updateLabel = updating ? 'Updating…' : updateReady ? 'Restart updated app' : 'Update app';
  function allowQueryDrop(event: React.DragEvent) {
    if (!locked && event.dataTransfer.types.includes(queryDragType)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }
  function addDroppedQuery(event: React.DragEvent) {
    if (!folder || locked || !event.dataTransfer.types.includes(queryDragType)) return;
    event.preventDefault();
    try {
      const { path, kind } = JSON.parse(event.dataTransfer.getData(queryDragType)) as FocusEntry;
      const exists = kind === 'file' ? folder.files.some(item => item.path === path) :
        kind === 'folder' && (folder.folders?.includes(path) || folder.files.some(item => item.path.startsWith(path + '/')));
      if (exists) {
        toggleFocus(path, kind);
        setSidebarTab('favorites');
      }
    } catch { /* Ignore unrelated drag data. */ }
  }

  return <div className={`app-shell ${screen === 'logs' ? 'logs-active' : 'query-active'}`}>
    {stripeColors && <div className="environment-border-edges" aria-hidden="true" style={{ backgroundImage: Array(4).fill(`repeating-linear-gradient(45deg, ${stripeColors[0]} 0 8px, ${stripeColors[1]} 8px 16px)`).join(',') }} />}
    <a className="skip-link" href="#query-editor">Skip to query editor</a>
    <header className="titlebar">
      <div className="brand-mark"><Braces size={21} /></div>
      <span className="brand">marklogic<span className="brand-secondary"> / workbench</span></span>
      <span className="preview-badge">DESKTOP PREVIEW</span>
      <div className="titlebar-right">{buildInfo&&<span title={`Running: ${buildInfo.executable}`} aria-label={`Build ${buildInfo.build}`}>Build {buildInfo.build}</span>}<span className="status-dot" /><span>Local workspace</span>
        <button className="app-update-button" aria-label={updateLabel} disabled={updating || mlcpBusy} onClick={() => void updateApp()} title="Build and install the app from this local checkout">{updating ? <LoaderCircle className="spin" size={13} /> : <RefreshCw size={13} />} <span>{updateLabel}</span></button>
      <SessionSelector active={session} sessions={sessions} focusOnMount={focusSelector}
        busy={locked || serverSaving || updating || mlcpBusy} onAction={changeSession} />
      <ConnectionSelector servers={workspace?.servers??[]} connection={{...connection, modulesDatabase}} disabled={locked} onApply={switchEnvironment}>
        {(draft, setDraft, changed) => <>
          <div className="pin-environment"><span>Pin selection</span><div>{[0,1,2,3].map(slot=><button key={slot} type="button" aria-label={`Pin selection to ${slot+1}`} title={`Pin ${draft.server || 'selection'} to ${slot+1}`} disabled={locked || !draft.server} onClick={()=>pinEnvironment(slot,draft)}>{slot+1}</button>)}</div></div>
          <label className="database-label">DATABASE<input aria-label="Database" list="databases" value={draft.database}
            disabled={locked || !draft.server} onChange={(e) => setDraft({...draft, database:e.target.value})} />
            <datalist id="databases">{(draft.server === connection.server ? databaseCatalog.capture?.data ?? [] : []).map((name) => <option key={name} value={name} />)}</datalist>
          </label>
          <button className="connect-button" disabled={locked || changed || !server || !database.trim() || databaseCatalog.busy}
            onClick={databaseCatalog.refresh}>{databaseCatalog.busy ? <LoaderCircle className="spin" size={14} /> : connected ? <Check size={14} /> : <RefreshCw size={14} />}
            {databaseCatalog.busy ? 'Connecting…' : connected ? 'Connected' : 'Connect'}</button>
          {draft.server === connection.server && <CaptureStatus {...databaseCatalog}/>}
          <label>MODULES DATABASE<input aria-label="Modules database" value={draft.modulesDatabase} disabled={locked} onChange={(e)=>setDraft({...draft, modulesDatabase:e.target.value})} /></label>
        </>}
      </ConnectionSelector>
      <div className="recent-environments" role="group" aria-label="Recent environments">
        {[0, 1, 2, 3].map(index => {
          const environment = pinnedEnvironments[index];
          const valid = environment && workspace?.servers.some(item => item.name === environment.server && (!environment.appServer || item.appServers.some(endpoint => endpoint.name === environment.appServer)));
          const label = environment ? `${environment.server} · ${environment.appServer || 'Profile default'}` : 'Empty slot · pin an environment from the connection picker';
          return <button key={index} style={valid ? { backgroundColor: environmentColor(workspace?.servers.find(item => item.name === environment.server)), color: '#000' } : undefined} aria-label={`Pinned environment ${index + 1}: ${label}`} title={`${index+1} · ${label}`} disabled={locked || !valid} onClick={() => valid && switchEnvironment(environment)}>{index + 1}</button>;
        })}
        <button aria-label={availableRecent[0] ? `Switch to previous environment: ${availableRecent[0].server} · ${availableRecent[0].appServer || 'Profile default'}` : 'Switch to previous environment'} title={availableRecent[0] ? `Switch to previous: ${availableRecent[0].server} · ${availableRecent[0].appServer || 'Profile default'}` : 'No previous environment'} disabled={locked || !availableRecent[0]} onClick={() => availableRecent[0] && switchEnvironment(availableRecent[0])}><ArrowLeftRight size={13}/></button>
      </div>
      </div>
    </header>
    <nav className="workspace-navigation" aria-label="Workspace">{([
        ['server', 'Connection', Settings2], ['documents', 'Documents', Files], ['query', 'Query', FileCode2], ['rest', 'REST', Globe2], ['topology', 'Topology', Network], ['meters', 'Meters', Gauge],
        ['corbi', 'CoRB', Workflow], ['mlcp', 'MLCP', FileInput], ['flux', 'Flux', ArrowRightLeft], ['logs', 'Logs', ScrollText],
      ] as const).map(([id, label, Icon]) => <button key={id} aria-label={label} title={label} aria-pressed={screen === id} onClick={() => setScreen(id)}><Icon size={14} aria-hidden="true" /><span>{label}</span></button>)}</nav>
    {updateMessage && <div className="app-update-message" role="status"><div className="app-update-content"><span>{updateMessage}</span>{updating && <><progress aria-label="Application update progress" /><span className="app-update-step">{updateProgress}</span></>}</div>{!updating && <button aria-label="Dismiss update message" onClick={() => setUpdateMessage('')}><X size={14} /></button>}</div>}


    {screen === 'flux' && <main className="workspace-placeholder"><h1>Flux</h1><p>This workspace is not available yet.</p></main>}
    <MlcpWorkspace active={screen === 'mlcp'} connection={connection} servers={workspace?.servers ?? []}
      busy={loading || switching || serverSaving || updating || mlcpBusy} onBusy={setMlcpBusy} />
    <CorbiWorkspace active={screen === 'corbi'} connection={connection} modulesDatabase={modulesDatabase} onDirty={setCorbiDirty}/>
    <DocumentsWorkspace key={`documents:${serverRevision}`} active={screen === 'documents'} connection={connection} onDirty={setDocumentsDirty} />
    <RestWorkspace modulesDatabase={modulesDatabase} active={screen === 'rest'} connection={connection} servers={workspace?.servers ?? []} onDirty={setRestDirty} onServer={selectServer} onAppServer={selectAppServer} serverRevision={serverRevision} />
    <LogsWorkspace sessionView="logs" key={serverRevision} active={screen === 'logs'} servers={workspace?.servers ?? []} connection={connection} disabled={locked}
      onServer={selectServer} onAppServer={selectAppServer} />

    <MetersWorkspace key={`meters:${serverRevision}:${connection.server}`} active={screen === 'meters'} connection={connection} />
    <TopologyWorkspace key={`topology:${serverRevision}`} active={screen === 'topology'} connection={connection} />

    <ServerWorkspace active={screen === 'server'} workspace={workspace} selectedServer={serverName} onDirtyChange={setServerDirty} onSavingChange={setServerSaving} onSaved={async(name)=>{
      const next=await api.loadWorkspace(); setWorkspace(next);
      if(name===serverName || !serverName){setServerName(name);if(!next.servers.find(s=>s.name===name)?.appServers.some(s=>s.name===appServer))setAppServer('');setServerRevision(n=>n+1);}
    }} />

    <div className="workspace-layout" style={{gridTemplateColumns:`${sidebarWidth}px 6px minmax(0,1fr)`}} hidden={screen !== 'query'}>
      <aside className="sidebar" aria-label="Query explorer">
        <div className="rest-sidebar-title"><FileCode2 size={18}/><strong>QUERIES</strong><span>{folder?.files.length??0} queries</span></div>
        <nav className="explorer-tabs" aria-label="Query explorer views">
          <div className="explorer-tab-row">
            <button aria-pressed={sidebarTab==='query'} onClick={()=>setSidebarTab('query')}><FolderTree size={13}/> Queries</button>
            <button aria-pressed={sidebarTab==='modules'} onClick={()=>setSidebarTab('modules')}><Files size={13}/> Modules</button>
            <button aria-pressed={sidebarTab==='recent'} onClick={()=>setSidebarTab('recent')}><Clock size={13}/> Recent <ExplorerCount count={recent.filter(item=>Date.now()-item.viewedAt<24*60*60*1000).length}/></button>
          </div>
          <button className="explorer-tab-favorites" title={`Favorites in ${session.name}`} onDragOver={allowQueryDrop} onDrop={addDroppedQuery} aria-pressed={sidebarTab==='favorites'} onClick={()=>setSidebarTab('favorites')}><Star size={13}/> Favorites <ExplorerCount count={focusEntries.length+favoriteModules.length}/></button>
        </nav>
        <div className="explorer-view query-explorer" hidden={sidebarTab!=='query'}>
        <div className="source-heading"><strong>FILES</strong><span>{folder?.files.length??0}</span></div>
        <button className="folder-button" onClick={() => void changeFolder()} disabled={locked || !workspace}>
          <FolderOpen size={16} /><span>{folder ? basename(folder.root) : 'Open a folder'}</span><Plus size={14} />
        </button>
        <p className="folder-path" title={folder?.root}>{folder?.root ?? 'Your queries live on your machine'}</p>
        <label className="file-search"><Search size={14} /><input aria-label="Filter query files" placeholder="Find a query…"
          value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
        <div className="file-list fused-files" onContextMenu={event=>{if(event.target===event.currentTarget&&folder&&!locked){event.preventDefault();beginCreate('');}}}>
          <QueryTree key={folder?.root} stateKey={`query.tree:${folder?.root ?? ""}`} items={folder?.files ?? []} folders={folder?.folders} filter={filter} selected={moduleContext?undefined:file?.path} disabled={locked} onCreate={beginCreate} onFocus={toggleFocus} onOpen={(item) => void openFile(folder!.files.find((f) => f.path === item.path)!)} onRename={item=>{setError('');setRenameName(item.path);setRenameTarget(item.path);}} onDelete={item=>void deleteQuery(item.path)} />
          {!files.length && <div className="empty-files">{loading ? 'Loading your workspace…' : filter ? 'No matching queries' : 'Open a query folder, or start with a scratch query.'}</div>}
        </div>
        <button className="new-query" disabled={locked} onClick={()=>addTab(newTab(crypto.randomUUID(),starters.javascript))}><Plus size={15}/> New scratch query</button>
        {Boolean(workspace?.trackedFolders.length) && <div className="tracked-folders">
          <label className="section-label" htmlFor="tracked-folder">SAVED FOLDERS</label>
          <select id="tracked-folder" value="" disabled={locked} onChange={(e) => void changeFolder(e.target.value)}>
            <option value="">Choose a folder…</option>
            {workspace?.trackedFolders.map((root) => <option key={root} value={root}>{root}</option>)}
          </select>
        </div>}
        {(focusEntries.length>0||favoriteModules.length>0)&&<section className="query-pinned-favorites" aria-label="Query favorites">
          <div className="source-heading"><strong>FAVORITES</strong><span>{focusEntries.length+favoriteModules.length}</span></div>
          {focusEntries.map(entry=><button className="query-favorite-link" key={`${entry.kind}:${entry.path}`} title={entry.path} onClick={()=>{
            if(entry.kind==='file'){const item=folder?.files.find(file=>file.path===entry.path);if(item)void openFile(item);}
            else setFilter(entry.path);
          }}><Star size={12}/><span>{entry.path}</span></button>)}
          {favoriteModules.map(context=><button className="query-favorite-link" key={moduleTabId(context)} title={`${context.connection.server} · ${context.database}`} onClick={()=>void openModule(context,false)}><Star size={12}/><span>{context.uri}</span><small>{context.connection.server}</small></button>)}
        </section>}
        </div>
        <div className="explorer-view query-explorer" hidden={sidebarTab!=='favorites'} onDragOver={allowQueryDrop} onDrop={addDroppedQuery}><div className="file-list fused-files"><div className="source-heading"><strong title={session.name}>{session.name}</strong></div>
          {favoriteModules.length>0&&<section className="focused-queries" aria-label="Favorite modules"><div className="source-heading"><strong>MODULES</strong><span>{favoriteModules.length}</span><button disabled={locked} onClick={()=>setFavoriteModules([])}>Clear all</button></div>
            {favoriteModules.map(context=><div className="focused-query" key={moduleTabId(context)}><div className="focused-query-heading"><button className="favorite-module-open" title={`${context.connection.server} · ${context.database}`} onClick={()=>{void openModule(context,false);setScreen('query');}} disabled={locked}><span>{context.uri}</span></button><button aria-label={`Remove favorite module ${context.uri}`} title="Remove favorite" disabled={locked} onClick={()=>toggleFavoriteModule(context)}><X size={13}/></button></div><small className="favorite-module-context">{context.connection.server} · {context.database}</small></div>)}
          </section>}
          {focusEntries.length>0&&<section className="focused-queries" aria-label="Focused queries"><div className="source-heading"><strong>QUERIES</strong><span>{focusEntries.length}</span><button disabled={locked} onClick={()=>updateFocus([])}>Clear all</button></div>
            {focusEntries.map(entry=>{const focusedFiles=folder?.files.filter(item=>entry.kind==='file'?item.path===entry.path:item.path.startsWith(`${entry.path}/`))??[];
              const focusedFolders=entry.kind==='folder'?(folder?.folders??[]).filter(path=>path===entry.path||path.startsWith(`${entry.path}/`)):[];
              return <div className="focused-query" key={`${entry.kind}:${entry.path}`}><div className="focused-query-heading"><span title={entry.path}>{entry.path}</span><button aria-label={`Unfocus ${entry.kind} ${entry.path}`} title="Unfocus" disabled={locked} onClick={()=>updateFocus(focusEntries.filter(item=>item.kind!==entry.kind||item.path!==entry.path))}><X size={13}/></button></div>
                <QueryTree stateKey={`query.focus-tree:${folder?.root}:${entry.path}`} onCreate={beginCreate} onRename={item=>{setError('');setRenameName(item.path);setRenameTarget(item.path);}} onDelete={item=>void deleteQuery(item.path)} items={focusedFiles} folders={focusedFolders} filter={filter} selected={moduleContext?undefined:file?.path} disabled={locked} onOpen={item=>{const match=folder?.files.find(f=>f.path===item.path);if(match)void openFile(match);}} />
              </div>;})}</section>}
{!focusEntries.length && <p className="empty-files">Drag a query or folder here, or pin it from the Queries view.</p>}</div></div>
        <div className="explorer-view" hidden={sidebarTab!=='modules'}><ModuleBrowser connection={connection} database={modulesDatabase} selectedUri={visibleModule?moduleContext?.uri:undefined} selectedPending={Boolean(visibleModule&&(modulePending||dirty))} revision={moduleRevision} disabled={Boolean(busy)||running||loading} favoriteUris={favoriteModules.filter(item=>JSON.stringify(item.connection)===JSON.stringify(connection)&&item.database===modulesDatabase).map(item=>item.uri)} onFavorite={uri=>toggleFavoriteModule({connection:{...connection},database:modulesDatabase,uri})} onOpen={(context, _content, pending) => openModule(context, pending)} onBusy={setModuleBusy} onError={setError}/></div>
        <section className="explorer-view recent-workspace" aria-label="Recently viewed files" hidden={sidebarTab!=='recent'}><div className="recent-heading"><strong>VIEWED IN THE LAST 24 HOURS</strong></div>{recent.filter(item=>Date.now()-item.viewedAt<24*60*60*1000).map(item=><button className="recent-file" key={item.id} onClick={()=>void openRecent(item)}><span>{item.kind==='module'?'MODULE':'QUERY'}</span><strong title={item.label}>{item.label}</strong><small>{new Date(item.viewedAt).toLocaleString()}</small></button>)}{!recent.some(item=>Date.now()-item.viewedAt<24*60*60*1000)&&<p>No files viewed in the last 24 hours.</p>}</section>
      </aside>

      <SidebarResizeHandle width={sidebarWidth} onChange={resizeSidebar}/>
      <main className="main-workspace">


        {workspace && !workspace.servers.length && <div className="setup-note">Add a server in the Connection tab. Profiles are saved in <code>{workspace.configPath}</code>.</div>}
        {error && <div className="error-banner" role="alert"><pre>{error}</pre><button aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}

        <div className="editor-tabs" role="tablist" aria-label="Open files">{tabs.map((tab)=><div key={tab.id} title="Drag to reorder" draggable={!locked} onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',tab.id);setDraggedTabId(tab.id);}} onDragOver={event=>{if(!draggedTabId)return;event.preventDefault();event.dataTransfer.dropEffect='move';const rect=event.currentTarget.getBoundingClientRect();const position=event.clientX<rect.left+rect.width/2?'before':'after';setTabDrop(old=>old?.id===tab.id&&old.position===position?old:{id:tab.id,position});}} onDrop={event=>{event.preventDefault();event.stopPropagation();moveTab(tab.id,tabDrop?.id===tab.id?tabDrop.position:(event.clientX<event.currentTarget.getBoundingClientRect().left+event.currentTarget.getBoundingClientRect().width/2?'before':'after'));}} onDragEnd={()=>{setDraggedTabId(null);setTabDrop(null);}} className={`editor-tab-item ${tab.id===activeTab.id?'active':''} ${tab.moduleContext&&(tab.modulePending||tab.source!==tab.savedSource)?'pending':''} ${draggedTabId===tab.id?'dragging':''} ${tabDrop?.id===tab.id?`drop-${tabDrop.position}`:''}`}>
          <button role="tab" aria-selected={tab.id===activeTab.id} aria-controls="query-editor" title={tab.moduleContext?`${tab.moduleContext.connection.server} / ${tab.moduleContext.database} / ${tab.file?.path}`:tab.file?.path??'Scratch query'} onClick={()=>setActiveTabId(tab.id)}>{tab.moduleContext?'M · ':''}{tab.file?basename(tab.file.path):'Scratch'}{tab.source!==tab.savedSource?' •':tab.moduleContext&&tab.modulePending?' !':''}</button>
          <button aria-label={`Close ${tab.file?.path??'scratch'}`} title="Close tab" disabled={Boolean(busy)||running} onClick={()=>void closeTab(tab.id)}><X size={12}/></button>
        </div>)}</div>
        {moduleContext && <div className={`module-sync-state ${modulePending||dirty?'pending':'clean'}`}>
          <span><strong>{modulePending||dirty?'UNSYNCED MODULE — sync or drop local changes':'Module synced'}</strong><small>{moduleContext.connection.server} · {moduleContext.database} · {moduleContext.uri}</small></span>
          <button aria-label="Sync module to server" title="Save current edits and sync to server" disabled={locked} onClick={()=>void syncModule()}><Upload size={16}/></button>
          <button aria-label="Drop module changes" title="Drop local edits and download server copy" disabled={locked} onClick={()=>void dropModule()}><RotateCcw size={16}/></button>
        </div>}
        <section className="editor-panel" id="query-editor" aria-label="Query editor">
          <div className="panel-toolbar"><div className="editor-tab"><FileCode2 size={15} />{file ? basename(file.path) : 'Untitled query'}
            {dirty && <span className="unsaved-dot" title="Unsaved changes" aria-label="Unsaved changes" />}</div>
            <div className="toolbar-actions"><select className="language-select" aria-label="Query language" value={language}
              disabled={locked || Boolean(file)} onChange={(e) => {
                const next = e.target.value as Language;
                if (source === starters[language]) {setSource(starters[next]);setSavedSource(starters[next]);setLanguage(next);}
                else setLanguage(next);
              }}>
              <option value="javascript">JavaScript</option><option value="xquery">XQuery</option><option value="text" disabled>Text</option>
            </select>{moduleContext&&<button className="icon-button" aria-label="Compare module" title="Compare with server snapshot" aria-pressed={compare} disabled={locked} onClick={()=>setCompare(!compare)}><Columns2 size={16}/></button>}<button className="icon-button" aria-label={moduleContext?'Save module locally':file?'Save query':'Save scratch query'} title={moduleContext?'Save locally; still needs server sync (⌘S / Ctrl+S)':file?'Save query (⌘S / Ctrl+S)':'Save scratch query with a name'}
              disabled={(Boolean(file)&&!dirty) || locked || (!file&&!folder)} onClick={() => file?void save():setShowScratchSave(true)}><Save size={16} /></button>
              {!moduleContext&&<><span className="toolbar-divider" /><button className="run-button" disabled={!server || locked || language === 'text' || !source.trim() || !database.trim()}
                onClick={() => void run()}>{running ? <LoaderCircle className="spin" size={14} /> : <Play size={13} fill="currentColor" />}
                {running ? 'Running…' : 'Run query'}<kbd>⌘ ↵</kbd></button></>}</div>
          </div>
          {moduleContext&&compare&&<div className="module-comparison"><div><strong>Server snapshot</strong><pre>{moduleOriginal}</pre></div><div><strong>Current edits</strong><pre>{source}</pre></div></div>}
          <div className="query-editor-layout"><div className="editor-body"><QueryEditor key={activeTab.id} source={source} language={language} onChange={setSource} disabled={locked} /></div>{language==='xquery'&&!moduleContext&&<ExternalVariables key={activeTab.id} source={source} values={activeTab.variableValues??{}} disabled={locked} onChange={variableValues=>{writeSessionValue(sessionKey(session.id, queryVariableKey(activeTab.id)), JSON.stringify(variableValues));setTabs(old=>old.map(tab=>tab.id===activeTab.id?{...tab,variableValues}:tab));}}/>}</div>
          {tabs.map(tab => tab.language !== 'text' && <OpenCodePrompt key={tab.id} tabId={tab.id} active={tab.id === selectedTabId}
            source={tab.source} language={tab.language} disabled={locked} preferredModel={openCodeModel}
            onSelectModel={setOpenCodeModel} favoriteModels={favoriteModels} onChangeFavorites={setFavoriteModels} onApply={applyOpenCodeRevision} />)}
          <div className="editor-footer"><span>{file ? file.path : 'Scratch draft · autosaved on this device'}</span>
            <span>{source.split('\n').length} lines <span className="footer-separator">/</span> UTF-8</span></div>
        </section>
        {showScratchSave&&<div className="scratch-save-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setShowScratchSave(false);}}><form className="scratch-save-dialog" role="dialog" aria-modal="true" aria-labelledby="scratch-save-title" onSubmit={event=>{event.preventDefault();void saveScratch();}}><h2 id="scratch-save-title">Save scratch query</h2><label>File name<input autoFocus required aria-label="File name" placeholder={language==='xquery'?'reports/check.xqy':'reports/check.sjs'} value={scratchName} onChange={event=>setScratchName(event.target.value)}/></label><p>Folders in the name will be created inside <code>{folder?.root}</code>. The file extension is added if omitted.</p>{error&&<div role="alert">{error}</div>}<div><button type="button" onClick={()=>setShowScratchSave(false)}>Cancel</button><button className="run-button" type="submit" disabled={locked||!scratchName.trim()}>Save query</button></div></form></div>}
        {createTarget!==null&&<div className="scratch-save-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setCreateTarget(null);}} onKeyDown={event=>{if(event.key==='Escape')setCreateTarget(null);}}><form className="scratch-save-dialog" role="dialog" aria-modal="true" aria-labelledby="create-query-title" onSubmit={event=>{event.preventDefault();void createQuery();}}><h2 id="create-query-title">New script</h2><label>File name<input autoFocus required aria-label="New script file name" placeholder="folder/name.xqy" value={createName} onChange={event=>setCreateName(event.target.value)}/></label><label>Language<select aria-label="New script language" value={createLanguage} onChange={event=>setCreateLanguage(event.target.value as 'xquery'|'javascript')}><option value="xquery">XQuery</option><option value="javascript">JavaScript</option></select></label><p>Enter a path relative to {folder?.root}. The file extension is added if omitted.</p>{error&&<div role="alert">{error}</div>}<div><button type="button" onClick={()=>setCreateTarget(null)}>Cancel</button><button className="run-button" type="submit" disabled={locked||!createName.trim()||createName.trim().endsWith('/')}>Create script</button></div></form></div>}
        {renameTarget!==null&&<div className="scratch-save-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setRenameTarget(null);}} onKeyDown={event=>{if(event.key==='Escape')setRenameTarget(null);}}><form className="scratch-save-dialog" role="dialog" aria-modal="true" aria-labelledby="rename-query-title" onSubmit={event=>{event.preventDefault();void renameQuery();}}><h2 id="rename-query-title">Rename query</h2><label>File name<input autoFocus required aria-label="New file name" value={renameName} onChange={event=>setRenameName(event.target.value)}/></label><p>Enter a path relative to {folder?.root}. Missing folders will be created.</p>{error&&<div role="alert">{error}</div>}<div><button type="button" onClick={()=>setRenameTarget(null)}>Cancel</button><button className="run-button" type="submit" disabled={locked||!renameName.trim()||renameName===renameTarget}>Rename</button></div></form></div>}

        {!moduleContext&&<><div className="results-resizer" role="separator" aria-label="Resize results" aria-orientation="horizontal" aria-valuemin={90} aria-valuemax={Math.max(120,window.innerHeight-200)} aria-valuenow={resultHeight} tabIndex={0} onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();resultDrag.current={y:e.clientY,height:resultHeight};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(resultDrag.current)setResultHeight(Math.max(90,Math.min(window.innerHeight-200,resultDrag.current.height+resultDrag.current.y-e.clientY)));}} onPointerUp={()=>{resultDrag.current=null;}} onPointerCancel={()=>{resultDrag.current=null;}} onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();setResultHeight(h=>Math.max(90,Math.min(window.innerHeight-200,h+(e.key==='ArrowUp'?20:-20))));}}}/><section className={`results-panel ${resultExpanded?'results-expanded':''}`} style={resultExpanded?undefined:{height:resultHeight}} aria-label="Query results" aria-busy={running}>
          <div className="panel-toolbar"><div className="results-title"><SquareTerminal size={16} /><nav className="query-output-tabs" aria-label="Query output views">{(['results','logs','split'] as const).map(mode=><button key={mode} aria-label={mode==='results'?'Show query results':mode==='logs'?'Show query logs':'Split results and logs'} aria-pressed={outputMode===mode} onClick={()=>{setOutputMode(mode);if(mode!=='results')setQueryLogsOpened(true);}}>{mode==='results'?'Results':mode==='logs'?'Logs':'Split'}</button>)}</nav>
            {result && <span className="result-count">{result.items.length}</span>}</div>
            <div className="result-options">{result && <span className="timing">{result.elapsedMs.toLocaleString()} ms</span>}
              <label className="result-format">Format <select aria-label="Result format" value={resultFormat} onChange={e=>{setResultFormat(e.target.value as ResultFormat);setPage(0);}}><option value="plain">Plain</option><option value="json">JSON</option><option value="xml">XML</option><option value="html">HTML</option><option value="csv">CSV</option><option value="psv">PSV</option><option value="tsv">TSV</option><option value="uris">URIs</option></select></label><button className="icon-button" aria-label={resultExpanded?'Restore results size':'Expand results'} title={resultExpanded?'Restore results size (Esc)':'Expand results'} onClick={()=>setResultExpanded(v=>!v)}>{resultExpanded?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button></div>
          </div>
          <div className={`query-output-layout output-${outputMode}`}>
          <div className="query-result-pane" hidden={outputMode==='logs'}>
          {result && <div className="result-context">{resultContext}</div>}
          <div className="results-body">
            {running ? <div className="results-empty"><LoaderCircle className="spin" size={24} /><strong>Running your query</strong><p>Waiting for MarkLogic to respond.</p></div>
              : result?.items.length ? <ResultItems items={result.items} page={page} format={resultFormat} connection={resultConnection} />
              : <div className="results-empty"><div className="empty-result-icon"><SquareTerminal size={23} /></div>
                <strong>{result ? 'Query completed with no output' : 'No results yet'}</strong>
                <p>{result ? 'MarkLogic returned an empty result sequence.' : '⌘ Enter to run'}</p>
                {!result && <span className="shortcut-hint"><kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to run</span>}</div>}
          </div>
          {pageCount > 1 && <div className="pagination"><span>Page {page + 1} of {pageCount}</span>
            <button aria-label="Previous results" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></button>
            <button aria-label="Next results" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></button></div>}
          </div>
          {queryLogsOpened&&<div className="query-log-pane" hidden={outputMode==='results'}><LogsWorkspace sessionView="query.logs" key={`query-logs:${serverRevision}`} embedded preferredPort={queryLogPort} refreshInterval={10000} active={screen==='query'&&outputMode!=='results'} servers={workspace?.servers??[]} connection={connection} disabled={false} onServer={selectServer} onAppServer={selectAppServer}/></div>}
          </div>
        </section></>}
        <footer className="workspace-status" role="status"><span><Circle size={7} fill="currentColor" />{busy || (running ? 'Query running' : notice)}</span>
          <span>{server?.endpoint ?? 'No server selected'}</span></footer>
      </main>
    </div>
  </div>;
}

const ResultItems = memo(function ResultItems({ items, page, format, connection }: { items: string[]; page: number; format:ResultFormat; connection:Connection|null }) {
  const [uriRows,setUriRows]=useState<UriResult[]|null>(null);
  const [uriError,setUriError]=useState('');
  useEffect(()=>{
    if(format!=='uris')return;
    let active=true;setUriRows(null);setUriError('');
    if(!connection){setUriError('Connection details are unavailable for these results.');return;}
    void api.queryUriMetadata(connection,items.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)).then(rows=>{if(active)setUriRows(rows);}).catch(error=>{if(active)setUriError(errorMessage(error));});
    return()=>{active=false;};
  },[format,items,page,connection]);
  const visible=items.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  if(format==='json')return <pre className="results-json">{prettyResults(visible)}</pre>;
  if(format==='xml')return visible.map((item,index)=><div className="result-item" key={page*PAGE_SIZE+index}><span className="result-index">{page*PAGE_SIZE+index+1}</span><pre>{formatXml(item)}</pre></div>);
  if(format==='html')return visible.map((item,index)=><div className="result-item" key={page*PAGE_SIZE+index}><span className="result-index">{page*PAGE_SIZE+index+1}</span><iframe className="result-html" title={`HTML result ${page*PAGE_SIZE+index+1}`} sandbox="" srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">${item}`} /></div>);
  if(format==='uris')return uriError?<p className="result-error" role="alert">{uriError}</p>:!uriRows?<p className="result-loading">Loading URI metadata…</p>:<table className="result-table"><thead><tr><th>#</th><th>URI</th><th>Collections</th><th>Permissions</th><th>Properties</th></tr></thead><tbody>{uriRows.map((row,i)=><tr key={i}><td>{page*PAGE_SIZE+i+1}</td><td>{row.uri}</td><td>{row.error??row.collections.join(', ')}</td><td>{row.permissions.join(', ')}</td><td>{row.propertyCount??'?'}</td></tr>)}</tbody></table>;
  if(format==='csv'||format==='psv'||format==='tsv'){
    const rows=delimitedRows(visible,format==='csv'?',':format==='psv'?'|':'\t');const count=Math.max(1,...rows.map(row=>row.length));
    return <table className="result-table"><thead><tr><th>#</th>{Array.from({length:count},(_,i)=><th key={i}>Column {i+1}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}><td>{page*PAGE_SIZE+i+1}</td>{Array.from({length:count},(_,j)=><td key={j}>{row[j]??''}</td>)}</tr>)}</tbody></table>;
  }
  return visible.map((item,index)=><div className="result-item" key={page*PAGE_SIZE+index}><span className="result-index">{page*PAGE_SIZE+index+1}</span><pre>{item}</pre></div>);
});

function basename(path: string) { return path.split(/[\\/]/).pop() || path; }
