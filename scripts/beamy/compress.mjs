// Packs public/mascot/beamy.glb with meshopt (3.5 MB -> 1.6 MB on 2027-01-02).
// Positions stay full floats, so skinning and every authored placement are
// unchanged. Run after a fresh export: node scripts/beamy/compress.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshoptEncoder } from 'meshoptimizer/encoder';

const [input, output] = process.argv.slice(2);
if (input === undefined || output === undefined) throw new Error('usage: compress.mjs <in.glb> <out.glb>');
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(input);
await doc.transform(
  reorder({ encoder: MeshoptEncoder }),
  quantize({ pattern: /^(NORMAL|JOINTS|WEIGHTS|TEXCOORD)/, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 8 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(output, doc);
