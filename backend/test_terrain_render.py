"""Checks the terrain engines on this machine. Run: .venv\\Scripts\\python test_terrain_render.py"""

import math

from terrain_render import RenderSettings, render_terrain

xs = [i * 10.0 for i in range(40)]
ys = [j * 10.0 for j in range(40)]
z = [[100 + 30 * math.sin(i / 5) * math.cos(j / 6) for i in range(40)] for j in range(40)]

matplotlib_result = render_terrain(
    xs, ys, z, RenderSettings(nodes=200, resolution="1280x720", engine="matplotlib")
)
assert matplotlib_result.data[:8] == b"\x89PNG\r\n\x1a\n", "matplotlib output is not a PNG"

with open("terrain_test.png", "wb") as handle:
    handle.write(matplotlib_result.data)

print("OK: terrain_test.png, engine:", matplotlib_result.engine)

pyvista_result = render_terrain(
    xs, ys, z, RenderSettings(nodes=200, resolution="1280x720", engine="pyvista")
)
assert pyvista_result.data[:8] == b"\x89PNG\r\n\x1a\n", "pyvista output is not a PNG"

with open("terrain_test_pyvista.png", "wb") as handle:
    handle.write(pyvista_result.data)

print("OK: terrain_test_pyvista.png, engine:", pyvista_result.engine, pyvista_result.note or "(no note)")