"""Shows the full PyVista error with its traceback. Run: .venv\\Scripts\\python diagnose_pyvista.py"""

import math
import traceback

import pyvista as pv

print("PyVista", pv.__version__)

try:
    plotter = pv.Plotter(off_screen=True, window_size=[640, 360])
    plotter.add_mesh(pv.Sphere())
    image = plotter.screenshot(return_img=True)
    plotter.close()
    print("Step 1 OK: basic PyVista screenshot works, image shape", image.shape)
except Exception:
    print("Step 1 FAILED: basic PyVista does not render on this machine")
    traceback.print_exc()
    raise SystemExit(1)

from terrain_render import RenderSettings, _draw_pyvista, prepare

xs = [i * 10.0 for i in range(40)]
ys = [j * 10.0 for j in range(40)]
z = [[100 + 30 * math.sin(i / 5) * math.cos(j / 6) for i in range(40)] for j in range(40)]

settings = RenderSettings(nodes=150, resolution="1280x720", engine="pyvista")
prepared = prepare(xs, ys, z, settings, max_nodes=400)

try:
    png = _draw_pyvista(prepared, settings, 1280)
    print("Step 2 OK: terrain drawn with PyVista,", len(png), "bytes")
except Exception:
    print("Step 2 FAILED: the terrain drawing code raised this error:")
    traceback.print_exc()