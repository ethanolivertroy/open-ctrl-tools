import { WEAVE_FRAG, WEAVE_VERT, WEAVE_VERTEX_COUNT } from './shaders';
import type { SkyMode } from './sky-mode';

type Playback = Exclude<SkyMode, 'off'>;

export interface CosmosHandle {
  readonly progress: number;
  setMode(mode: Playback): void;
  destroy(): void;
}

interface CosmosOptions {
  compare: Element;
  assess: Element;
  mode: Playback;
  initialProgress?: number;
  onFirstFrame(): void;
}

/** The two stops are scroll offsets where the corresponding section is in view. */
export function chapterProgress(scroll: number, compare: number, assess: number): number {
  if (scroll <= 0) return 0;
  if (scroll >= assess) return 1;
  if (scroll <= compare) return .5 * scroll / compare;
  return .5 + .5 * (scroll - compare) / (assess - compare);
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('Could not allocate the weave program');
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, WEAVE_VERT], [gl.FRAGMENT_SHADER, WEAVE_FRAG]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Could not allocate the weave shader');
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Weave shader failed to compile');
        gl.attachShader(program, shader);
      } finally {
        gl.deleteShader(shader);
      }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Weave program failed to link');
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }
}

export function createCosmos(canvas: HTMLCanvasElement, options: CosmosOptions): CosmosHandle | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const program = createProgram(gl);
  gl.useProgram(program);
  gl.disable(gl.DITHER); // The fragment shader sets its own ordered thresholds.
  gl.enable(gl.DEPTH_TEST);
  const progressUniform = gl.getUniformLocation(program, 'uProgress');

  let mode = options.mode;
  let compareStop = 0;
  let assessStop = 0;
  let progress = options.initialProgress ?? 0;
  let drawnProgress = -1;
  let frame = 0;
  let dirty = true;
  let lost = false;

  function draw() {
    frame = 0;
    if (!gl || lost || document.hidden) return;
    if (mode === 'drift') progress = chapterProgress(window.scrollY, compareStop, assessStop);
    if (!dirty && progress === drawnProgress) return;

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(progressUniform, progress);
    gl.drawArrays(gl.TRIANGLES, 0, WEAVE_VERTEX_COUNT);
    if (drawnProgress < 0) options.onFirstFrame();
    drawnProgress = progress;
    dirty = false;
  }

  function schedule() {
    if (!frame && !document.hidden && !lost) frame = requestAnimationFrame(draw);
  }

  function measure() {
    if (!gl || lost) return;
    // One dither cell stays about two CSS pixels wide, including on retina.
    // Cap the backing store for ultrawide displays.
    const cssWidth = Math.max(1, canvas.clientWidth);
    const cssHeight = Math.max(1, canvas.clientHeight);
    const scale = Math.min(.58, Math.sqrt(720000 / (cssWidth * cssHeight)));
    const width = Math.max(1, Math.round(cssWidth * scale));
    const height = Math.max(1, Math.round(cssHeight * scale));
    if (canvas.width !== width || canvas.height !== height || drawnProgress < 0) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      dirty = true;
    }

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const centerStop = (section: Element) => {
      const rect = section.getBoundingClientRect();
      return window.scrollY + rect.top + rect.height / 2 - window.innerHeight * .53;
    };
    assessStop = Math.max(0, Math.min(maxScroll, centerStop(options.assess)));
    compareStop = Math.max(0, Math.min(assessStop, centerStop(options.compare)));
    schedule();
  }

  function onScroll() {
    if (mode === 'drift') schedule();
  }
  function invalidate() {
    dirty = true;
    schedule();
  }
  function onContextLost(event: Event) {
    event.preventDefault(); // Allow the island to rebuild after a GPU reset.
    lost = true;
    cancelAnimationFrame(frame);
    frame = 0;
  }
  const resizeObserver = new ResizeObserver(measure);
  for (const element of [canvas, document.body, options.compare, options.assess]) resizeObserver.observe(element);
  window.addEventListener('resize', measure);
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', invalidate);
  canvas.addEventListener('webglcontextlost', onContextLost);
  measure();

  return {
    get progress() { return progress; },
    setMode(next) {
      mode = next;
      if (mode === 'drift') schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', invalidate);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      gl.deleteProgram(program);
    },
  };
}
