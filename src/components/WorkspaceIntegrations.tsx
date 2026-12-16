import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  googleSignIn,
  googleSignOut,
  initWorkspaceAuth,
} from '../lib/workspaceAuth';
import {
  createDriveFile,
  deleteDriveFile,
  formatSheetRange,
  getSpreadsheetMetadata,
  listDriveFiles,
  listGmailMessages,
  openGooglePicker,
  parseCsvGrid,
  readSheetRange,
  sendGmailMessage,
  stringifyCsvGrid,
  trashGmailMessage,
  updateSheetRange,
  type DriveFileItem,
  type GmailMessageSummary,
  type SpreadsheetMetadata,
} from '../lib/workspaceApis';

type WorkspaceTab = 'drive' | 'sheets' | 'gmail';

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'danger' | 'primary';
  onConfirm: () => Promise<void>;
}

function isSafeHttpsUrl(url?: string): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function WorkspaceIntegrations() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('drive');
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Drive + Picker state
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [pickedFile, setPickedFile] = useState<DriveFileItem | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [newFileContent, setNewFileContent] = useState('');

  // Sheets state
  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [spreadsheetMeta, setSpreadsheetMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState('');
  const [cellRange, setCellRange] = useState('A1:F20');
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
  const [sheetDraftCsv, setSheetDraftCsv] = useState('');
  const [sheetsLoading, setSheetsLoading] = useState(false);

  // Gmail state
  const [gmailQuery, setGmailQuery] = useState('');
  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  useEffect(() => {
    const unsubscribe = initWorkspaceAuth(
      (user, token) => {
        setGoogleUser(user);
        setAccessToken(token);
        setNeedsAuth(false);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
      },
    );
    return unsubscribe;
  }, []);

  const requireToken = async (): Promise<string | null> => {
    const token = accessToken || (await getWorkspaceAccessToken());
    if (!token) {
      setNeedsAuth(true);
      return null;
    }
    return token;
  };

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    setErrorMessage(null);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      setStatusMessage(`Connected Google account ${result.user.email || result.user.displayName || ''}.`);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Google sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await googleSignOut();
    setGoogleUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setDriveFiles([]);
    setGmailMessages([]);
    setSpreadsheetMeta(null);
    setSheetRows([]);
    setPickedFile(null);
    setStatusMessage('Disconnected Google Workspace session.');
  };

  const loadDrive = async (tokenOverride?: string) => {
    const token = tokenOverride || (await requireToken());
    if (!token) return;
    setDriveLoading(true);
    setErrorMessage(null);
    try {
      const files = await listDriveFiles(token, driveQuery);
      setDriveFiles(files);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to list Google Drive files.');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleOpenPicker = async () => {
    const token = await requireToken();
    if (!token) return;
    setErrorMessage(null);
    try {
      const selected = await openGooglePicker(token);
      if (selected) {
        setPickedFile(selected);
        setStatusMessage(`Selected "${selected.name}" from Google Picker.`);
        if (selected.mimeType === 'application/vnd.google-apps.spreadsheet') {
          setSpreadsheetId(selected.id);
        }
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Google Picker failed to open.');
    }
  };

  const handleCreateDriveFile = (event: FormEvent) => {
    event.preventDefault();
    if (!newFileName.trim()) {
      setErrorMessage('Enter a file name before creating a Drive file.');
      return;
    }
    const targetName = newFileName.trim();
    setPendingAction({
      title: `Create "${targetName}" in Google Drive?`,
      description: `This will create a new plain text file named "${targetName}" in your Google Drive.`,
      confirmLabel: 'Create File',
      tone: 'primary',
      onConfirm: async () => {
        const token = await requireToken();
        if (!token) return;
        await createDriveFile(token, targetName, newFileContent, 'text/plain');
        setNewFileName('');
        setNewFileContent('');
        setStatusMessage(`Created "${targetName}" in Google Drive.`);
        await loadDrive(token);
      },
    });
  };

  const requestDeleteDriveFile = (file: DriveFileItem) => {
    setPendingAction({
      title: `Delete "${file.name}" from Google Drive?`,
      description: `This will permanently delete "${file.name}" (${file.id}) from your Google Drive. This action cannot be undone.`,
      confirmLabel: 'Delete File',
      tone: 'danger',
      onConfirm: async () => {
        const token = await requireToken();
        if (!token) return;
        await deleteDriveFile(token, file.id);
        setDriveFiles((prev) => prev.filter((item) => item.id !== file.id));
        if (pickedFile?.id === file.id) setPickedFile(null);
        setStatusMessage(`Deleted "${file.name}" from Google Drive.`);
      },
    });
  };

  const loadSpreadsheet = async (idOverride?: string) => {
    const token = await requireToken();
    if (!token) return;
    const targetId = (idOverride ?? spreadsheetId).trim();
    if (!targetId) {
      setErrorMessage('Enter or pick a Spreadsheet ID first.');
      return;
    }
    setSheetsLoading(true);
    setErrorMessage(null);
    try {
      const meta = await getSpreadsheetMetadata(token, targetId);
      setSpreadsheetMeta(meta);
      const firstSheet = meta.sheets[0]?.title || '';
      setSelectedSheetTitle(firstSheet);
      if (firstSheet) {
        const fullRange = formatSheetRange(firstSheet, cellRange);
        const rows = await readSheetRange(token, targetId, fullRange);
        setSheetRows(rows);
        setSheetDraftCsv(stringifyCsvGrid(rows));
      } else {
        setSheetRows([]);
        setSheetDraftCsv('');
      }
      setStatusMessage(`Loaded spreadsheet "${meta.title}".`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to load spreadsheet.');
    } finally {
      setSheetsLoading(false);
    }
  };

  const handleReadSheetTab = async () => {
    const token = await requireToken();
    if (!token || !spreadsheetMeta || !selectedSheetTitle) return;
    setSheetsLoading(true);
    setErrorMessage(null);
    try {
      const fullRange = formatSheetRange(selectedSheetTitle, cellRange);
      const rows = await readSheetRange(token, spreadsheetMeta.spreadsheetId, fullRange);
      setSheetRows(rows);
      setSheetDraftCsv(stringifyCsvGrid(rows));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to read spreadsheet range.');
    } finally {
      setSheetsLoading(false);
    }
  };

  const requestUpdateSheetValues = (event: FormEvent) => {
    event.preventDefault();
    if (!spreadsheetMeta || !selectedSheetTitle) {
      setErrorMessage('Load a spreadsheet and select a sheet tab before saving.');
      return;
    }
    const parsedRows = parseCsvGrid(sheetDraftCsv);
    if (parsedRows.length === 0) {
      setErrorMessage('Enter at least one CSV row to write to the sheet.');
      return;
    }
    const targetRange = formatSheetRange(selectedSheetTitle, cellRange);
    setPendingAction({
      title: `Overwrite range ${targetRange} in "${spreadsheetMeta.title}"?`,
      description: `This will write ${parsedRows.length} row(s) to ${targetRange} in spreadsheet "${spreadsheetMeta.title}".`,
      confirmLabel: 'Update Sheet',
      tone: 'primary',
      onConfirm: async () => {
        const token = await requireToken();
        if (!token) return;
        await updateSheetRange(token, spreadsheetMeta.spreadsheetId, targetRange, parsedRows);
        setSheetRows(parsedRows);
        setStatusMessage(`Updated ${parsedRows.length} row(s) in ${targetRange}.`);
      },
    });
  };

  const loadGmail = async (tokenOverride?: string) => {
    const token = tokenOverride || (await requireToken());
    if (!token) return;
    setGmailLoading(true);
    setErrorMessage(null);
    try {
      const messages = await listGmailMessages(token, gmailQuery);
      setGmailMessages(messages);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to load Gmail messages.');
    } finally {
      setGmailLoading(false);
    }
  };

  const requestSendEmail = (event: FormEvent) => {
    event.preventDefault();
    if (!composeTo.trim() || !composeSubject.trim()) {
      setErrorMessage('Recipient and subject are required to send an email.');
      return;
    }
    const to = composeTo.trim();
    const subject = composeSubject.trim();
    const body = composeBody;
    setPendingAction({
      title: `Send email to ${to}?`,
      description: `Subject: "${subject}". This will send an email from your connected Gmail account.`,
      confirmLabel: 'Send Email',
      tone: 'primary',
      onConfirm: async () => {
        const token = await requireToken();
        if (!token) return;
        await sendGmailMessage(token, to, subject, body);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setStatusMessage(`Sent email "${subject}" to ${to}.`);
        await loadGmail(token);
      },
    });
  };

  const requestTrashEmail = (msg: GmailMessageSummary) => {
    setPendingAction({
      title: `Move email "${msg.subject}" to Trash?`,
      description: `From: ${msg.from}. This will move the selected message to your Gmail Trash.`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
      onConfirm: async () => {
        const token = await requireToken();
        if (!token) return;
        await trashGmailMessage(token, msg.id);
        setGmailMessages((prev) => prev.filter((item) => item.id !== msg.id));
        setStatusMessage(`Moved "${msg.subject}" to Gmail Trash.`);
      },
    });
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    setConfirmBusy(true);
    setErrorMessage(null);
    try {
      await pendingAction.onConfirm();
      setPendingAction(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Operation failed.');
      setPendingAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="text-xs uppercase tracking-wider text-neutral-500 mb-2">
            Connected Services
          </p>
          <h2 className="text-2xl font-medium">Google Workspace</h2>
          <p className="text-sm text-neutral-400 mt-1">
            Browse Drive files, pick documents, read and edit Sheets, and manage Gmail with explicit approval on every change.
          </p>
        </div>

        {needsAuth ? (
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isLoggingIn}
            className="inline-flex items-center gap-3 rounded-md border border-[#747775] bg-white px-4 py-2 text-sm font-medium text-[#1f1f1f] shadow-sm transition hover:bg-neutral-100 disabled:opacity-60"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="h-4 w-4 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{isLoggingIn ? 'Signing in…' : 'Sign in with Google'}</span>
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <span className="text-xs text-neutral-400">
              {googleUser?.email || googleUser?.displayName || 'Google Connected'}
            </span>
            <button
              type="button"
              onClick={handleGoogleSignOut}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10 hover:text-white"
            >
              <LogOut size={13} />
              Sign Out
            </button>
          </div>
        )}
      </div>

      {authError && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {authError}
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {errorMessage}
        </div>
      )}
      {statusMessage && (
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          {statusMessage}
        </div>
      )}

      {needsAuth ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-8 text-center">
          <p className="text-sm text-neutral-300">
            Sign in with your Google account to access Drive, Picker, Sheets, and Gmail inside this workspace.
          </p>
          <p className="text-xs text-neutral-500 mt-2">
            Access tokens stay in memory for the active browser session only.
          </p>
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Google Workspace services" className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'drive'}
              onClick={() => setActiveTab('drive')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                activeTab === 'drive'
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-white/[0.03] text-neutral-300 hover:bg-white/10'
              }`}
            >
              <HardDrive size={14} />
              Drive & Picker
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sheets'}
              onClick={() => setActiveTab('sheets')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                activeTab === 'sheets'
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-white/[0.03] text-neutral-300 hover:bg-white/10'
              }`}
            >
              <FileSpreadsheet size={14} />
              Google Sheets
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'gmail'}
              onClick={() => setActiveTab('gmail')}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                activeTab === 'gmail'
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-white/[0.03] text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Mail size={14} />
              Gmail
            </button>
          </div>

          {activeTab === 'drive' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="drive-search" className="sr-only">
                  Search Drive files
                </label>
                <input
                  id="drive-search"
                  type="text"
                  value={driveQuery}
                  onChange={(e) => setDriveQuery(e.target.value)}
                  placeholder="Filter Drive files by name..."
                  className="flex-1 min-w-[200px] rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                />
                <button
                  type="button"
                  onClick={() => loadDrive()}
                  disabled={driveLoading}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-2 text-xs text-white hover:bg-white/10"
                >
                  {driveLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                  Load Files
                </button>
                <button
                  type="button"
                  onClick={handleOpenPicker}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-2 text-xs font-medium text-black hover:bg-neutral-200"
                >
                  <FolderOpen size={13} />
                  Pick from Drive
                </button>
              </div>

              {pickedFile && (
                <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs uppercase tracking-wider text-blue-300">Picked File</div>
                    <div className="text-sm font-medium text-white mt-0.5">{pickedFile.name}</div>
                    <div className="text-xs text-neutral-400 font-mono mt-0.5">
                      {pickedFile.id} · {pickedFile.mimeType}
                    </div>
                  </div>
                  {pickedFile.mimeType === 'application/vnd.google-apps.spreadsheet' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSpreadsheetId(pickedFile.id);
                        setActiveTab('sheets');
                        void loadSpreadsheet(pickedFile.id);
                      }}
                      className="rounded-md bg-white px-3 py-1.5 text-xs font-medium text-black hover:bg-neutral-200"
                    >
                      Open in Sheets
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleCreateDriveFile} className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Create Text File in Drive
                </div>
                <div className="grid gap-3 md:grid-cols-[220px_1fr_auto]">
                  <div>
                    <label htmlFor="new-drive-name" className="sr-only">
                      New file name
                    </label>
                    <input
                      id="new-drive-name"
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="notes.txt"
                      className="w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-drive-content" className="sr-only">
                      New file content
                    </label>
                    <input
                      id="new-drive-content"
                      type="text"
                      value={newFileContent}
                      onChange={(e) => setNewFileContent(e.target.value)}
                      placeholder="File content..."
                      className="w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
                  >
                    <Plus size={13} />
                    Create File
                  </button>
                </div>
              </form>

              <div className="divide-y divide-white/5 rounded-xl border border-white/10">
                {driveFiles.map((file) => (
                  <div key={file.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-neutral-200">{file.name}</div>
                      <div className="truncate text-neutral-500 font-mono">
                        {file.mimeType} · {file.id}
                      </div>
                    </div>
                    {file.mimeType === 'application/vnd.google-apps.spreadsheet' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSpreadsheetId(file.id);
                          setActiveTab('sheets');
                          void loadSpreadsheet(file.id);
                        }}
                        className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-neutral-300 hover:bg-white/10 hover:text-white"
                      >
                        Open Sheet
                      </button>
                    )}
                    {isSafeHttpsUrl(file.webViewLink) && (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${file.name} in Google Drive`}
                        className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2.5 py-1 text-neutral-300 hover:bg-white/10 hover:text-white"
                      >
                        <ExternalLink size={12} />
                        Open
                      </a>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete ${file.name}`}
                      onClick={() => requestDeleteDriveFile(file)}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 size={12} />
                      Delete
                    </button>
                  </div>
                ))}
                {driveFiles.length === 0 && (
                  <p className="px-4 py-8 text-center text-xs text-neutral-500">
                    Click &ldquo;Load Files&rdquo; or &ldquo;Pick from Drive&rdquo; to inspect your Google Drive files.
                  </p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'sheets' && (
            <div className="space-y-6">
              <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                <div>
                  <label htmlFor="spreadsheet-id-input" className="block text-xs text-neutral-400 mb-1">
                    Spreadsheet ID
                  </label>
                  <input
                    id="spreadsheet-id-input"
                    type="text"
                    value={spreadsheetId}
                    onChange={(e) => setSpreadsheetId(e.target.value)}
                    placeholder="Paste Spreadsheet ID or choose one from Drive & Picker"
                    className="w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600"
                  />
                </div>
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => void loadSpreadsheet()}
                    disabled={sheetsLoading}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
                  >
                    {sheetsLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                    Load Spreadsheet
                  </button>
                </div>
              </div>

              {spreadsheetMeta && (
                <div className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <div className="text-xs text-neutral-500">Spreadsheet</div>
                      <div className="text-sm font-medium text-white">{spreadsheetMeta.title}</div>
                    </div>
                    <div className="ml-auto flex flex-wrap items-end gap-3">
                      <div>
                        <label htmlFor="sheet-tab-select" className="block text-xs text-neutral-400 mb-1">
                          Sheet Tab
                        </label>
                        <select
                          id="sheet-tab-select"
                          value={selectedSheetTitle}
                          onChange={(e) => setSelectedSheetTitle(e.target.value)}
                          className="rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white"
                        >
                          {spreadsheetMeta.sheets.map((sheet) => (
                            <option key={sheet.sheetId} value={sheet.title}>
                              {sheet.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="sheet-range-input" className="block text-xs text-neutral-400 mb-1">
                          Range
                        </label>
                        <input
                          id="sheet-range-input"
                          type="text"
                          value={cellRange}
                          onChange={(e) => setCellRange(e.target.value)}
                          className="w-28 rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleReadSheetTab}
                        className="rounded-md border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/20"
                      >
                        Read Range
                      </button>
                    </div>
                  </div>

                  {sheetRows.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-white/10">
                      <table className="w-full text-left text-xs">
                        <tbody>
                          {sheetRows.map((row, rowIndex) => (
                            <tr key={rowIndex} className="border-b border-white/5 last:border-0">
                              {row.map((cell, cellIndex) => (
                                <td key={cellIndex} className="px-3 py-2 font-mono text-neutral-200 border-r border-white/5 last:border-0">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <form onSubmit={requestUpdateSheetValues} className="space-y-2">
                    <label htmlFor="sheet-csv-editor" className="block text-xs text-neutral-400">
                      Edit CSV Rows (comma-separated)
                    </label>
                    <textarea
                      id="sheet-csv-editor"
                      rows={4}
                      value={sheetDraftCsv}
                      onChange={(e) => setSheetDraftCsv(e.target.value)}
                      placeholder="Column A, Column B&#10;Value 1, Value 2"
                      className="w-full rounded-md border border-white/10 bg-black/40 p-3 font-mono text-xs text-white placeholder:text-neutral-600"
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
                    >
                      Save Sheet Values
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {activeTab === 'gmail' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="gmail-search" className="sr-only">
                  Search Gmail messages
                </label>
                <input
                  id="gmail-search"
                  type="text"
                  value={gmailQuery}
                  onChange={(e) => setGmailQuery(e.target.value)}
                  placeholder="Search Gmail (e.g. is:unread or from:alerts@...)..."
                  className="flex-1 min-w-[200px] rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                />
                <button
                  type="button"
                  onClick={() => loadGmail()}
                  disabled={gmailLoading}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-2 text-xs font-medium text-black hover:bg-neutral-200"
                >
                  {gmailLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                  Load Messages
                </button>
              </div>

              <form onSubmit={requestSendEmail} className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Compose Email
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label htmlFor="gmail-to" className="block text-xs text-neutral-400 mb-1">
                      To
                    </label>
                    <input
                      id="gmail-to"
                      type="email"
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      placeholder="recipient@example.com"
                      className="w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="gmail-subject" className="block text-xs text-neutral-400 mb-1">
                      Subject
                    </label>
                    <input
                      id="gmail-subject"
                      type="text"
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="Infrastructure update"
                      className="w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="gmail-body" className="block text-xs text-neutral-400 mb-1">
                    Message Body
                  </label>
                  <textarea
                    id="gmail-body"
                    rows={3}
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    placeholder="Write your message..."
                    className="w-full rounded-md border border-white/10 bg-black/40 p-3 text-xs text-white placeholder:text-neutral-600"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
                >
                  <Send size={13} />
                  Send Email
                </button>
              </form>

              <div className="divide-y divide-white/5 rounded-xl border border-white/10">
                {gmailMessages.map((msg) => (
                  <div key={msg.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-medium text-neutral-100">{msg.subject}</div>
                      <div className="text-neutral-400">
                        {msg.from} {msg.date ? `· ${msg.date}` : ''}
                      </div>
                      <p className="text-neutral-500 line-clamp-2">{msg.snippet}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Move ${msg.subject} to trash`}
                      onClick={() => requestTrashEmail(msg)}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 size={12} />
                      Trash
                    </button>
                  </div>
                ))}
                {gmailMessages.length === 0 && (
                  <p className="px-4 py-8 text-center text-xs text-neutral-500">
                    Click &ldquo;Load Messages&rdquo; to inspect recent Gmail messages.
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="workspace-confirm-title"
          className="fixed inset-0 z-[250] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#101010] p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle
                size={20}
                className={pendingAction.tone === 'danger' ? 'text-rose-400 shrink-0 mt-0.5' : 'text-amber-400 shrink-0 mt-0.5'}
              />
              <div className="space-y-2">
                <h3 id="workspace-confirm-title" className="text-base font-medium text-white">
                  {pendingAction.title}
                </h3>
                <p className="text-xs leading-relaxed text-neutral-400">
                  {pendingAction.description}
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingAction(null)}
                className="rounded-md border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-neutral-200 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={executeConfirmedAction}
                className={`rounded-md px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60 ${
                  pendingAction.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {confirmBusy ? 'Working…' : pendingAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
