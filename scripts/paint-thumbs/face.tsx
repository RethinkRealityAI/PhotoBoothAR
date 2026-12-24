/**
 * The page make.mjs films: one face paint on the platform's stand-in guest,
 * through the booth's own paint layer. Never shipped to a guest.
 */
import { Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import FacePaintLayer from '../../src/components/ar/FacePaintLayer';
import { defaultColorsFor, FACE_PAINT_DESIGN_IDS } from '../../src/lib/facePaint/designs';
import { paintReaction } from '../../src/lib/facePaint/reactions';

const W = 720, H = 1280;
/** The painted part of the stand-in's face, square, in picture pixels. */
const CROP = { x: 217, y: 454, size: 310 };
const OUT = 192;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const win = window as any;
let root: Root | null = null;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

win.paintIds = () => [...FACE_PAINT_DESIGN_IDS];

win.initFace = async (url: string) => {
  const img = new Image();
  img.src = url;
  await img.decode();
  const [c, x] = canvas(W, H);
  x.drawImage(img, 0, 0, W, H);
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  const finder = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'CPU' },
    runningMode: 'IMAGE', outputFacialTransformationMatrixes: true, numFaces: 1,
  });
  const r = finder.detect(c);
  Object.assign(win.S, {
    src: c,
    lm: { landmarks: r.faceLandmarks[0], matrix: r.facialTransformationMatrixes[0].data, aspect: W / H },
  });
};

function drawn(): boolean {
  const gl = document.querySelector('#r canvas');
  if (!(gl instanceof HTMLCanvasElement)) return false;
  const [, x] = canvas(48, 86);
  x.drawImage(gl, 0, 0, 48, 86);
  return x.getImageData(0, 0, 48, 86).data.some((v, i) => i % 4 === 3 && v > 40);
}

/** A paint that answers a face is pictured lit up: that is what the guest gets. */
win.paintThumb = async (id: string) => {
  root ??= createRoot(document.getElementById('r')!);
  const spec = { design: id, colors: defaultColorsFor(id), opacity: 0.95 };
  root.render(
    <div style={{ width: W, height: H }}>
      <Canvas key={id} camera={{ position: [0, 0, 0], fov: 63, near: 0.1, far: 1000 }} dpr={1} gl={{ alpha: true, preserveDrawingBuffer: true }}>
        <Suspense fallback={null}>
          <FacePaintLayer spec={spec} videoId="v" mirror={false} reacts={paintReaction(id) === null} />
        </Suspense>
      </Canvas>
    </div>,
  );
  // Wait for the first drawn paint, then for its second coat to finish spreading.
  const t0 = performance.now();
  while (!drawn()) {
    if (performance.now() - t0 > 15000) throw new Error(`${id} drew nothing`);
    await new Promise((done) => setTimeout(done, 100));
  }
  await new Promise((done) => setTimeout(done, 1300));
  const [whole, x] = canvas(W, H);
  x.drawImage(win.S.src, 0, 0);
  x.drawImage(document.querySelector('#r canvas') as HTMLCanvasElement, 0, 0, W, H);
  const [thumb, t] = canvas(OUT, OUT);
  t.imageSmoothingQuality = 'high';
  t.drawImage(whole, CROP.x, CROP.y, CROP.size, CROP.size, 0, 0, OUT, OUT);
  return thumb.toDataURL('image/webp', 0.84);
};
