export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: SheetTabInfo[];
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildRawEmailMessage(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const safeTo = params.to.replace(/[\r\n]+/g, ' ').trim();
  const safeSubject = params.subject.replace(/[\r\n]+/g, ' ').trim();
  const raw = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    params.body,
  ].join('\r\n');
  return encodeBase64Url(raw);
}

export function parseGmailHeaders(
  headers: Array<{ name?: string; value?: string }> = [],
): { subject: string; from: string; date: string } {
  const lookup = new Map<string, string>();
  for (const h of headers) {
    if (h.name && h.value) {
      lookup.set(h.name.toLowerCase(), h.value);
    }
  }
  return {
    subject: lookup.get('subject') || '(No subject)',
    from: lookup.get('from') || 'Unknown sender',
    date: lookup.get('date') || '',
  };
}

export function formatDriveQuery(searchTerm: string): string {
  const trimmed = searchTerm.trim();
  if (!trimmed) {
    return 'trashed = false';
  }
  const escaped = trimmed.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `trashed = false and name contains '${escaped}'`;
}

export function formatSheetRange(sheetTitle: string, cellRange: string): string {
  const safeTitle = sheetTitle.replace(/'/g, "''");
  const cleanRange = cellRange.trim() || 'A1:F20';
  return `'${safeTitle}'!${cleanRange}`;
}

export function getPickerOrigin(loc: {
  origin: string;
  ancestorOrigins?: { length: number; [index: number]: string };
}): string {
  const origin = new URL(loc.origin);
  if (origin.protocol !== 'https:' && origin.protocol !== 'http:') {
    throw new Error('Google Picker requires an HTTP(S) application origin.');
  }
  // Google Picker must be bound to this application origin, never a parent frame.
  return origin.origin;
}

export function parseCsvGrid(text: string): string[][] {
  if (!text.trim()) return [];
  return text
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => line.split(',').map((cell) => cell.trim()));
}

export function stringifyCsvGrid(rows: string[][]): string {
  return rows.map((row) => row.join(', ')).join('\n');
}

async function googleFetchJson<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    let message = `Google API request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // Ignore JSON parse errors on non-JSON failure responses
    }
    throw new Error(message);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function listDriveFiles(
  accessToken: string,
  searchTerm = '',
): Promise<DriveFileItem[]> {
  const q = encodeURIComponent(formatDriveQuery(searchTerm));
  const fields = encodeURIComponent('files(id,name,mimeType,modifiedTime,webViewLink,size)');
  const data = await googleFetchJson<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?pageSize=25&orderBy=modifiedTime%20desc&q=${q}&fields=${fields}`,
    accessToken,
  );
  return data.files || [];
}

export async function createDriveFile(
  accessToken: string,
  name: string,
  content: string,
  mimeType = 'text/plain',
): Promise<DriveFileItem> {
  const boundary = 'c107_workspace_boundary_' + Math.random().toString(36).slice(2);
  const metadata = JSON.stringify({ name: name.trim(), mimeType });
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  return googleFetchJson<DriveFileItem>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink,size',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await googleFetchJson<void>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    accessToken,
    { method: 'DELETE' },
  );
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string,
): Promise<SpreadsheetMetadata> {
  const data = await googleFetchJson<{
    spreadsheetId?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`,
    accessToken,
  );

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    sheets: (data.sheets || [])
      .map((sheet) => ({
        sheetId: sheet.properties?.sheetId ?? 0,
        title: sheet.properties?.title ?? 'Sheet',
      })),
  };
}

export async function readSheetRange(
  accessToken: string,
  spreadsheetId: string,
  range: string,
): Promise<string[][]> {
  const data = await googleFetchJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken,
  );
  return data.values || [];
}

export async function updateSheetRange(
  accessToken: string,
  spreadsheetId: string,
  range: string,
  values: string[][],
): Promise<{ updatedCells?: number }> {
  return googleFetchJson<{ updatedCells?: number }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
    },
  );
}

export async function listGmailMessages(
  accessToken: string,
  query = '',
): Promise<GmailMessageSummary[]> {
  const qParam = query.trim() ? `&q=${encodeURIComponent(query.trim())}` : '';
  const listData = await googleFetchJson<{ messages?: Array<{ id: string; threadId: string }> }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12${qParam}`,
    accessToken,
  );

  const refs = listData.messages || [];
  const details = await Promise.all(
    refs.map((ref) =>
      googleFetchJson<{
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: Array<{ name?: string; value?: string }> };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        accessToken,
      ),
    ),
  );

  return details.map((msg) => {
    const parsed = parseGmailHeaders(msg.payload?.headers);
    return {
      id: msg.id,
      threadId: msg.threadId,
      subject: parsed.subject,
      from: parsed.from,
      date: parsed.date,
      snippet: msg.snippet || '',
    };
  });
}

export async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  body: string,
): Promise<{ id: string }> {
  const raw = buildRawEmailMessage({ to, subject, body });
  return googleFetchJson<{ id: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    },
  );
}

export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  await googleFetchJson<unknown>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/trash`,
    accessToken,
    { method: 'POST' },
  );
}

interface GooglePickerGlobal {
  gapi?: {
    load: (
      api: string,
      options: {
        callback: () => void;
        onerror?: () => void;
        ontimeout?: () => void;
        timeout?: number;
      },
    ) => void;
  };
  google?: {
    picker?: {
      ViewId: { DOCS: unknown };
      Action: { PICKED: string; CANCEL: string; ERROR?: string; HIDE?: string };
      PickerBuilder: new () => {
        addView: (view: unknown) => GooglePickerBuilder;
        setOAuthToken: (token: string) => GooglePickerBuilder;
        setOrigin: (origin: string) => GooglePickerBuilder;
        setCallback: (cb: (data: GooglePickerResponse) => void) => GooglePickerBuilder;
        build: () => { setVisible: (visible: boolean) => void };
      };
    };
  };
}

type GooglePickerBuilder = InstanceType<
  NonNullable<NonNullable<GooglePickerGlobal['google']>['picker']>['PickerBuilder']
>;

interface GooglePickerResponse {
  action: string;
  docs?: Array<{
    id: string;
    name: string;
    mimeType: string;
    url?: string;
  }>;
}

let pickerScriptPromise: Promise<void> | null = null;

function loadGooglePickerApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker is only available in browser contexts.'));
  }
  const win = window as unknown as GooglePickerGlobal;
  if (win.google?.picker) return Promise.resolve();
  if (pickerScriptPromise) return pickerScriptPromise;

  pickerScriptPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      fail(new Error('Timed out while loading Google Picker.'));
    }, 15_000);

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve();
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      pickerScriptPromise = null;
      reject(error);
    };
    const loadPickerModule = () => {
      if (!win.gapi) {
        fail(new Error('Google API loader did not initialize.'));
        return;
      }
      try {
        win.gapi.load('picker', {
          callback: finish,
          onerror: () => fail(new Error('Google Picker module failed to load.')),
          ontimeout: () => fail(new Error('Google Picker module load timed out.')),
          timeout: 10_000,
        });
      } catch {
        fail(new Error('Google Picker module failed to initialize.'));
      }
    };

    let script = document.getElementById('c107-google-picker-api') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = 'c107-google-picker-api';
      script.src = 'https://apis.google.com/js/api.js';
      script.async = true;
      script.defer = true;
    }

    if (script.isConnected && win.gapi) {
      loadPickerModule();
      return;
    }
    script.addEventListener('load', loadPickerModule, { once: true });
    script.addEventListener('error', () => fail(new Error('Failed to load Google Picker script.')), {
      once: true,
    });
    if (!script.isConnected) document.head.appendChild(script);
  });

  return pickerScriptPromise;
}

export async function openGooglePicker(accessToken: string): Promise<DriveFileItem | null> {
  if (!accessToken.trim()) throw new Error('A Google access token is required.');
  await loadGooglePickerApi();
  const win = window as unknown as GooglePickerGlobal;
  const pickerApi = win.google?.picker;
  if (!pickerApi) throw new Error('Google Picker API is unavailable.');

  const pickerOrigin = getPickerOrigin(window.location);

  return new Promise((resolve, reject) => {
    let picker: { setVisible: (visible: boolean) => void } | null = null;
    let settled = false;
    const timeoutId = window.setTimeout(() => finish(null), 5 * 60 * 1000);

    const finish = (result: DriveFileItem | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      try {
        picker?.setVisible(false);
      } catch {
        // The Picker may already have closed itself.
      }
      resolve(result);
    };

    try {
      picker = new pickerApi.PickerBuilder()
        .addView(pickerApi.ViewId.DOCS)
        .setOAuthToken(accessToken)
        .setOrigin(pickerOrigin)
        .setCallback((data: GooglePickerResponse) => {
          if (data.action === pickerApi.Action.PICKED) {
            const doc = data.docs?.[0];
            finish(
              doc
                ? {
                    id: doc.id,
                    name: doc.name,
                    mimeType: doc.mimeType,
                    webViewLink: doc.url,
                  }
                : null,
            );
            return;
          }

          if (
            data.action === pickerApi.Action.CANCEL ||
            data.action === pickerApi.Action.ERROR ||
            data.action === pickerApi.Action.HIDE
          ) {
            finish(null);
          }
        })
        .build();

      picker.setVisible(true);
    } catch (error) {
      settled = true;
      window.clearTimeout(timeoutId);
      reject(error instanceof Error ? error : new Error('Failed to open Google Picker.'));
    }
  });
}
