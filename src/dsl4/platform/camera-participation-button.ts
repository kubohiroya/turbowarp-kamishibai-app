export interface Dsl4CameraParticipationLabels {
  readonly join: string;
  readonly starting: string;
  readonly joined: string;
  /** Shown beside the button when the camera could not be opened. */
  readonly unavailable: string;
}

interface CameraStream {
  getTracks(): ReadonlyArray<{stop(): void}>;
}

/**
 * The title's on/off button for taking part with a camera.
 *
 * `<usermedia>` exists in few browsers and cannot be switched off again, while taking part is a
 * choice the viewer may take back. So this asks for the camera from an ordinary click.
 */
export function createDsl4CameraParticipationButton(options: {
  document: Document;
  container: {append(...nodes: Node[]): void};
  labels: Dsl4CameraParticipationLabels;
  openCamera: () => Promise<CameraStream>;
  /** Share the opened camera. The owner stops it from here on. */
  adopt: (stream: CameraStream) => Promise<unknown>;
  release: () => void;
  onError?: (error: unknown) => void;
}) {
  const {document, labels} = options;
  const root = document.createElement('div');
  root.dataset.dsl4CameraParticipation = 'off';
  // Sized from the Stage like the title's other buttons, so it stays below the credits on a phone.
  Object.assign(root.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: '.6em',
    fontSize: 'clamp(10px, 2.3cqw, 16px)',
  });
  const button = document.createElement('button');
  button.type = 'button';
  Object.assign(button.style, {
    minHeight: 'min(44px, 5.2cqw)',
    padding: '.2em 1.1em',
    border: '2px solid #00614f',
    borderRadius: '22px',
    font: '600 1em/1.3 system-ui, sans-serif',
    whiteSpace: 'nowrap',
    pointerEvents: 'auto',
    cursor: 'pointer',
  });
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  Object.assign(status.style, {
    font: '.9em/1.3 system-ui, sans-serif',
    color: '#1f2d2a',
    background: '#f6fffc',
  });
  root.append(button, status);
  let state: 'off' | 'starting' | 'on' = 'off';
  // Each click and disposal starts a new generation, so a late permission answer is dropped.
  let generation = 0;

  function show(next: typeof state, message = '') {
    state = next;
    root.dataset.dsl4CameraParticipation = next;
    button.textContent =
      next === 'on' ? labels.joined : next === 'starting' ? labels.starting : labels.join;
    button.setAttribute('aria-pressed', String(next === 'on'));
    button.style.background = next === 'on' ? '#007f68' : '#ffffff';
    button.style.color = next === 'on' ? '#ffffff' : '#00493c';
    status.textContent = message;
  }

  async function join() {
    const current = ++generation;
    show('starting');
    let stream: CameraStream | null = null;
    try {
      stream = await options.openCamera();
      if (current !== generation) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      await options.adopt(stream);
      if (current !== generation) {
        options.release();
        return;
      }
      show('on');
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (current !== generation) return;
      show('off', labels.unavailable);
      options.onError?.(error);
    }
  }

  const handleClick = () => {
    if (state === 'off') {
      void join();
      return;
    }
    generation += 1;
    if (state === 'on') options.release();
    show('off');
  };
  button.addEventListener('click', handleClick);
  show('off');
  options.container.append(root);

  return Object.freeze({
    dispose() {
      generation += 1;
      button.removeEventListener('click', handleClick);
      root.remove();
    },
  });
}
