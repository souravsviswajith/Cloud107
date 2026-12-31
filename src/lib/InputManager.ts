export type EventHandler<T = unknown> = (data: T) => void;

// In-process event bus. Map/Set avoid prototype-key collisions and allow
// deterministic unsubscription when views or managers are disposed.
export class EventBus {
  private readonly listeners = new Map<string, Set<EventHandler>>();

  on<T = unknown>(event: string, callback: EventHandler<T>): () => void {
    if (!event || event.length > 128 || typeof callback !== 'function') {
      throw new TypeError('Invalid event subscription.');
    }
    let eventListeners = this.listeners.get(event);
    if (!eventListeners) {
      eventListeners = new Set<EventHandler>();
      this.listeners.set(event, eventListeners);
    }
    eventListeners.add(callback as EventHandler);

    return () => this.off(event, callback);
  }

  once<T = unknown>(event: string, callback: EventHandler<T>): () => void {
    let unsubscribe: () => void = () => {};
    const wrapped: EventHandler<T> = (data) => {
      unsubscribe();
      callback(data);
    };
    unsubscribe = this.on(event, wrapped);
    return unsubscribe;
  }

  off<T = unknown>(event: string, callback: EventHandler<T>): void {
    const eventListeners = this.listeners.get(event);
    if (!eventListeners) return;
    eventListeners.delete(callback as EventHandler);
    if (eventListeners.size === 0) this.listeners.delete(event);
  }

  emit(event: string, data?: unknown): void {
    const eventListeners = this.listeners.get(event);
    if (!eventListeners) return;
    for (const callback of [...eventListeners]) callback(data);
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  clear(event?: string): void {
    if (event === undefined) this.listeners.clear();
    else this.listeners.delete(event);
  }
}

export const globalEventBus = new EventBus();

export class InputManager {
  private pressedKeys = new Set<string>();
  private pressedMouseButtons = new Set<number>();
  private modifiers = { ctrl: false, shift: false, alt: false, meta: false };
  private inputQueue: unknown[] = [];
  private isCapturing = true;
  private pointerLocked = false;
  private eventBus: EventBus;

  constructor(eventBus?: EventBus) {
    this.eventBus = eventBus || globalEventBus;
  }

  public setPointerLocked(locked: boolean) {
    this.pointerLocked = locked;
  }

  public simulateKeyDown(key: string) {
    if (!this.isCapturing) return;
    this.pressedKeys.add(key);
  }

  public simulateMouseDown(button: number) {
    if (!this.isCapturing) return;
    this.pressedMouseButtons.add(button);
  }

  public getPressedKeys() {
    return Array.from(this.pressedKeys);
  }

  public getPressedMouseButtons() {
    return Array.from(this.pressedMouseButtons);
  }

  public getPendingQueueSize() {
    return this.inputQueue.length;
  }

  public handleFocusLoss() {
    this.isCapturing = false;
    this.pressedKeys.clear();
    this.pressedMouseButtons.clear();
    this.modifiers = { ctrl: false, shift: false, alt: false, meta: false };
    this.inputQueue = [];
    this.eventBus.emit('input-reset', { reason: 'focus-loss' });
  }

  public handleFocusRegain() {
    this.isCapturing = true;
    if (this.pointerLocked) this.eventBus.emit('pointer-lock-restore');
  }

  public isInputCapturing() {
    return this.isCapturing;
  }
}

export const globalInputManager = new InputManager(globalEventBus);
