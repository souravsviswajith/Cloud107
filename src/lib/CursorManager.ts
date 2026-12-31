import { EventBus, globalEventBus } from './InputManager';

export interface CursorData {
  id: string;
  base64Image?: string;
  cssCursor?: string;
  hotspotX: number;
  hotspotY: number;
  scale?: number;
}

const MAX_CURSOR_CACHE_ENTRIES = 128;
const MAX_CURSOR_IMAGE_BASE64_LENGTH = 32 * 1024;
const SAFE_CURSOR_KEYWORDS = new Set([
  'auto',
  'default',
  'none',
  'context-menu',
  'help',
  'pointer',
  'progress',
  'wait',
  'cell',
  'crosshair',
  'text',
  'vertical-text',
  'alias',
  'copy',
  'move',
  'no-drop',
  'not-allowed',
  'grab',
  'grabbing',
  'all-scroll',
  'col-resize',
  'row-resize',
  'n-resize',
  'e-resize',
  's-resize',
  'w-resize',
  'ne-resize',
  'nw-resize',
  'se-resize',
  'sw-resize',
  'ew-resize',
  'ns-resize',
  'nesw-resize',
  'nwse-resize',
  'zoom-in',
  'zoom-out',
]);

export class CursorManager {
  private cache = new Map<string, string>();
  private currentCursorId: string | null = null;
  private containerElement: HTMLElement | null = null;
  private eventBus: EventBus;
  private isConnected = false;
  private readonly unsubscribeListeners: Array<() => void> = [];

  constructor(eventBus?: EventBus) {
    this.eventBus = eventBus || globalEventBus;
    this.setupListeners();
  }

  public attach(element: HTMLElement) {
    if (this.containerElement && this.containerElement !== element) {
      this.containerElement.style.cursor = 'auto';
    }
    this.containerElement = element;
    this.applyCurrentCursor();
  }

  public detach() {
    if (this.containerElement) this.containerElement.style.cursor = 'auto';
    this.containerElement = null;
  }

  public dispose() {
    this.detach();
    for (const unsubscribe of this.unsubscribeListeners.splice(0)) unsubscribe();
    this.cache.clear();
    this.currentCursorId = null;
  }

  private setupListeners() {
    this.unsubscribeListeners.push(
      this.eventBus.on<CursorData>('cursor-update', (data) => this.handleCursorUpdate(data)),
      this.eventBus.on('stream-reconnected', () => {
        this.isConnected = true;
        this.applyCurrentCursor();
      }),
      this.eventBus.on('stream-disconnected', () => {
        this.isConnected = false;
        if (this.containerElement) this.containerElement.style.cursor = 'default';
      }),
    );
  }

  private resolveSafeCursor(data: CursorData): string {
    if (typeof data.cssCursor === 'string') {
      const keyword = data.cssCursor.trim().toLowerCase();
      if (SAFE_CURSOR_KEYWORDS.has(keyword)) return keyword;
    }

    const image = data.base64Image;
    if (
      typeof image !== 'string' ||
      image.length === 0 ||
      image.length > MAX_CURSOR_IMAGE_BASE64_LENGTH ||
      !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(image)
    ) {
      return 'default';
    }

    const hotspotX = data.hotspotX;
    const hotspotY = data.hotspotY;
    const scale = data.scale ?? 1;
    if (
      !Number.isFinite(hotspotX) ||
      !Number.isFinite(hotspotY) ||
      hotspotX < 0 ||
      hotspotX > 128 ||
      hotspotY < 0 ||
      hotspotY > 128 ||
      !Number.isFinite(scale) ||
      scale < 0.5 ||
      scale > 4
    ) {
      return 'default';
    }

    const x = Math.round(hotspotX / scale);
    const y = Math.round(hotspotY / scale);
    return `url('data:image/png;base64,${image}') ${x} ${y}, auto`;
  }

  public handleCursorUpdate(data: CursorData) {
    if (
      !data ||
      typeof data !== 'object' ||
      typeof data.id !== 'string' ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(data.id)
    ) {
      this.currentCursorId = null;
      if (this.containerElement) this.containerElement.style.cursor = 'default';
      return;
    }

    if (this.cache.has(data.id)) this.cache.delete(data.id);
    this.cache.set(data.id, this.resolveSafeCursor(data));

    while (this.cache.size > MAX_CURSOR_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }

    this.currentCursorId = data.id;
    this.applyCurrentCursor();
  }

  private applyCurrentCursor() {
    if (!this.containerElement || !this.currentCursorId) return;
    const cursor = this.cache.get(this.currentCursorId);
    this.containerElement.style.cursor = cursor ?? 'default';
  }

  public getCacheSize() {
    return this.cache.size;
  }

  public clearCache() {
    this.cache.clear();
    this.currentCursorId = null;
    if (this.containerElement) this.containerElement.style.cursor = 'default';
  }
}

export const globalCursorManager = new CursorManager(globalEventBus);
