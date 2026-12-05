# stdin json {prims:[{pos:[...], idx:[...]}]} -> stdout json {prims:[{xref, idx, uv}]}
import sys, json, numpy as np, xatlas
d = json.load(sys.stdin)
at = xatlas.Atlas()
for p in d['prims']:
    at.add_mesh(np.array(p['pos'], np.float32).reshape(-1, 3), np.array(p['idx'], np.uint32).reshape(-1, 3))
po = xatlas.PackOptions(); po.resolution = 1024; po.padding = 4; po.bilinear = True
at.generate(xatlas.ChartOptions(), po)
out = []
for i in range(len(d['prims'])):
    vm, idx, uv = at[i]
    out.append({'xref': vm.astype(int).tolist(), 'idx': idx.reshape(-1).astype(int).tolist(), 'uv': uv.reshape(-1).round(6).tolist()})
sys.stderr.write('atlas util %.2f\n' % at.utilization)
json.dump({'prims': out}, sys.stdout)
