"""Checks the terrain engine on this machine. Run: .venv\\Scripts\\python test_terrain_render.py"""

import math

from terrain_render import RenderSettings, render_terrain, render_turntable

xs = [i * 10.0 for i in range(40)]
ys = [j * 10.0 for j in range(40)]
z = [[100 + 30 * math.sin(i / 5) * math.cos(j / 6) for i in range(40)] for j in range(40)]

still = render_terrain(xs, ys, z, RenderSettings(nodes=200, resolution="1280x720", engine="matplotlib"))
assert still.data[:8] == b"\x89PNG\r\n\x1a\n", "still image is not a PNG"
with open("terrain_test.png", "wb") as handle:
    handle.write(still.data)
print("OK: terrain_test.png, engine:", still.engine)

pv = render_terrain(xs, ys, z, RenderSettings(nodes=200, resolution="1280x720", engine="pyvista"))
print("PyVista test engine:", pv.engine, pv.note or "(no note)")
if pv.engine == "pyvista":
    with open("terrain_test_pyvista.png", "wb") as handle:
        handle.write(pv.data)

spin = render_turntable(xs, ys, z, RenderSettings(nodes=150, resolution="1280x720", engine="matplotlib"), frames=4)
assert spin.data[:6] in (b"GIF87a", b"GIF89a"), "turntable is not a GIF"
with open("terrain_turntable_test.gif", "wb") as handle:
    handle.write(spin.data)
print("OK: terrain_turntable_test.gif")