import { FLIGHT_FRAG, FULLSCREEN_VERT } from './shaders';
import type { SkyMode } from './sky-mode';

type Playback = Exclude<SkyMode, 'off'>;

export interface CosmosHandle {
  readonly progress: number;
  setMode(mode: Playback): void;
  destroy(): void;
}

interface CosmosOptions {
  ascent: Element;
  orbit: Element;
  mode: Playback;
  initialProgress?: number;
  onFirstFrame(): void;
}

/** The two stops are scroll offsets where the corresponding section is in view. */
export function flightProgress(scroll: number, ascent: number, orbit: number): number {
  if (scroll <= 0) return 0;
  if (scroll >= orbit) return 1;
  if (scroll <= ascent) return .5 * scroll / ascent;
  return .5 + .5 * (scroll - ascent) / (orbit - ascent);
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('Could not allocate the sky program');
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, FULLSCREEN_VERT], [gl.FRAGMENT_SHADER, FLIGHT_FRAG]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Could not allocate the sky shader');
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Sky shader failed to compile');
        gl.attachShader(program, shader);
      } finally {
        gl.deleteShader(shader);
      }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Sky program failed to link');
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }
}

export function createCosmos(canvas: HTMLCanvasElement, options: CosmosOptions): CosmosHandle | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const program = createProgram(gl);
  gl.useProgram(program);
  gl.disable(gl.DITHER); // The fragment shader sets its own ordered thresholds.
  const sizeUniform = gl.getUniformLocation(program, 'uSize');
  const progressUniform = gl.getUniformLocation(program, 'uProgress');
  const lightUniform = gl.getUniformLocation(program, 'uLight');
  const monochromeUniform = gl.getUniformLocation(program, 'uMonochrome');

  let mode = options.mode;
  let ascentStop = 0;
  let orbitStop = 0;
  let progress = options.initialProgress ?? 0;
  let drawnProgress = -1;
  let frame = 0;
  let dirty = true;
  let lost = false;

  function draw() {
    frame = 0;
    if (!gl || lost || document.hidden) return;
    if (mode === 'drift') progress = flightProgress(window.scrollY, ascentStop, orbitStop);
    if (!dirty && progress === drawnProgress) return;

    const theme = document.documentElement.dataset.theme;
    gl.uniform1i(lightUniform, Number(theme === 'bw-light' || theme === 'clean-light'));
    gl.uniform1i(monochromeUniform, Number(theme === 'bw-light' || theme === 'bw-dark'));
    gl.uniform1f(progressUniform, progress);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
      gl.uniform2f(sizeUniform, width, height);
      dirty = true;
    }

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const centerStop = (section: Element) => {
      const rect = section.getBoundingClientRect();
      return window.scrollY + rect.top + rect.height / 2 - window.innerHeight * .53;
    };
    orbitStop = Math.max(0, Math.min(maxScroll, centerStop(options.orbit)));
    ascentStop = Math.max(0, Math.min(orbitStop, centerStop(options.ascent)));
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
  const themeObserver = new MutationObserver(invalidate);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const resizeObserver = new ResizeObserver(measure);
  for (const element of [canvas, document.body, options.ascent, options.orbit]) resizeObserver.observe(element);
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
      themeObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', invalidate);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      gl.deleteProgram(program);
    },
  };
}
