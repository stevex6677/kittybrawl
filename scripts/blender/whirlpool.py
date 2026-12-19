"""Blender 5.3 -b --factory-startup --python scripts/blender/whirlpool.py
Riviera pool furniture, orbiting duck and recessed hydraulic impeller.
The duck faces +X so its accessories stay aligned with the physics heading.
"""
from math import sin, cos, pi, tau, exp
from pathlib import Path
from random import Random
import sys
import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from resort_mesh import finishes, surface, emit, tube, radial, up

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / 'public/models/whirlpool'
out.mkdir(exist_ok=True, parents=True)
rng = Random(31415)
finishes([('Vinyl', .27, .01), ('Steel', .32, .72), ('Ceramic', .26, .06),
          ('Limewash', .84, 0), ('Bloom', .68, 0)])


def turn(center, profile, color, finish='Steel', segments=48):
    def section(u, v):
        r, h = profile[round(v*(len(profile)-1))]
        p = Vector(center) + up*h + radial(u*tau)*r
        return p, 1, (u, v)
    surface(segments, len(profile)-1, section, color, finish)


def oval(center, size, color, finish, steps=16):
    def sample(u, v):
        ring = radial(tau*u)*sin(pi*v)-up*cos(pi*v)
        return Vector(center) + Vector(a*b for a,b in zip(ring, size)), 1, (u,v)
    surface(steps, steps//2, sample, color, finish)


# Welded PVC body. The stern rises to a soft point, the sides pull in at
# the lip of the weld, and the neck blends into the head without a collar.
profiles = [(-12, -1, 0, 0), (-9,-1,33,29), (-3,-1,44,39), (5,-2,49,43),
            (9,-2,50,44), (10,-2,49,43), (12,-2,50,44), (19,-2,51,44),
            (27,-2,50,42), (34,-2,48,39), (40,0,44,34), (45,5,37,28),
            (47,13,28,23), (48,20,21,20), (50,24,18,19), (53,26,20,21),
            (59,27,24,24), (66,27,25,25), (72,27,24,24), (79,27,21,21),
            (84,27,17,17), (88,27,11,11), (90,27,6,6), (91,27,0,0)]


def body(u, v):
    a = tau*u
    h, x, w, d = profiles[round(v*(len(profiles)-1))]
    tail = max(0, -cos(a))**12 * exp(-((h-39)/10)**2)
    pleat = .32*sin(28*a + h*.06) * exp(-((h-10)/6)**2)
    return (x+(w+pleat)*cos(a)-tail*12, h+tail*14, (d+pleat)*sin(a)), .84+.16*v, (u,v)


surface(64, len(profiles)-1, body, 'ffcf0a', 'Vinyl')
tube([body(i/64, 5/(len(profiles)-1))[0] for i in range(65)], .85, 'ffba03', 'Vinyl', 5)
for sign in (-1, 1):
    def wing(u,v):
        a = tau*u
        t = 2*v-1
        r = sin(pi*v)**.64
        p = (-7+29*t, 26+14*r*cos(a)-6*t+4*t*t,
             sign*(35+10*r*sin(a)-6*t*t+1.4*cos(3*a)*r))
        return p, .9+.1*cos(a), (u,v)
    surface(24, 12, wing, 'ffba07', 'Vinyl')
    # Flush inflation plug behind each wing.
    oval((-31, 37, sign*23), (3.9, 2.4, 3.7), 'f7a109', 'Vinyl', 10)
    oval((-31, 38, sign*24), (2.6, 2.1, 2.5), 'ffdb49', 'Vinyl', 10)

for sign in (-1,1):
    def bill(u, v):
        a = u*tau
        flare = sin(pi*v)**.55
        return (43+v*(24+sign*1.6), 60+sign*(3.3+flare*3.5*cos(a))+3.2*v*v,
                (14.8+sign)*sin(a)*flare), .87+.13*v, (u,v)
    surface(26, 12, bill, 'ff6417' if sign > 0 else 'e9410d', 'Vinyl')
    oval((54, 67.3, sign*5.7), (1.8,.54,1), '8e3012', 'Vinyl', 10)
emit('Duck')

# Radius 100. Fixed stator surrounds a separate rotating swept impeller.
turn((0,0,0), [(0,-4),(108,-4),(110,-1),(110,2),(108,4),(98,4),(96,0),(0,0)],
     '122c3e', segments=96)
turn((0,0,0), [(97,4),(98,7),(100,8),(108,8),(110,7),(111,4)], 'adc2cc', segments=96)
for i in range(36):
    a = tau*i/36
    turn(radial(a)*104, [(2.1,8),(2.1,9.4),(1.8,9.9),(0,9.9)], 'd5b170', segments=6)
for i in range(24):
    a = tau*i/24
    tube([radial(a)*89+up*9, radial(a+.045)*96+up*8], 1.8, '879ba1')
emit('Intake')

turn((0,0,0), [(0,1),(22,1),(23,6),(22,13),(18,16),(9,17),(0,17)], 'dbac62')
turn((0,0,0), [(0,17),(8,17),(7,19),(0,20)], '456470', segments=12)
for i in range(10):
    def blade(u,v):
        a = i*tau/10 + v*v*.7 + u*(.52-.24*v)
        p = radial(a)*(19+68*v)+up*(3+u*7+3*sin(pi*v))
        return p, .5+.5*u, (u,v)
    surface(4, 14, blade, '9ebac8', 'Steel')
    tube([blade(1, j/14)[0] for j in range(15)], 1.45, 'fbd18a', sides=5)
emit('Rotor')

# Poolside rotunda with a tiled cupola, fluted columns and brass ribs.
white = 'fff5df'
turn((0,0,0), [(0,0),(77,0),(77,4),(72,5),(72,9),(0,9)], white, 'Limewash', 64)
for i in range(8):
    a = (i+.5)*tau/8
    base = radial(a)*61
    turn(base, [(8,9),(8,12),(6,13),(6,16),(4.8,17),(4.3,64),(6,66),
                (6,69),(8,70),(8,73)], white, 'Limewash', 16)
    for height in (15,66):
        turn(base, [(6.3,height),(6.5,height+1),(6.3,height+2)], 'd9a859', segments=16)
    for j in range(8):
        d = radial(j*tau/8)
        tube([base+d*4.6+up*17, base+d*4.1+up*64], .62, 'e6d4b5', 'Limewash', 4)
    # Semicircular arcade joining adjacent capitals.
    def arch(u,v):
        angle = pi*u
        r = 18 + 4*v
        return radial(a+pi/8)*56+radial(a+pi/8+pi/2)*r*cos(angle)+up*(55+sin(angle)*r), 1, (u,v)
    surface(20, 1, arch, white, 'Limewash')
turn((0,0,0), [(0,72),(69,72),(70,75),(72,76),(72,80),(76,81),(76,84),(0,84)],
     white, 'Limewash', 64)
turn((0,0,0), [(72,76),(73,77),(73,80),(72,80)], '18658f', 'Ceramic', 64)


def dome(a,t):
    return radial(a)*(69*cos(t*1.51)) + up*(84+44*sin(t*1.51))


for i in range(40):
    for j in range(9):
        def tiles(u,v):
            a = (i+u)*tau/40
            t = (j+v)/9
            p = dome(a,t)+up*sin(pi*v)*.65
            return p, .75+.25*sin(pi*v), (u,v)
        surface(2, 3, tiles, rng.choice(['1282b8','1575ad','1d659e','1f85b4']), 'Ceramic')
    if i%5 == 0:
        tube([dome(i*tau/40,j/16) for j in range(17)], 1.18, 'ffd582')
turn((0,0,0), [(7,126),(7,130),(3,132),(2,137),(0,139)], 'f2c984')
oval((0,137,0), (4,4,4), 'ffc350', 'Steel')
emit('Rotunda')

# Terracotta amphora with clusters of bougainvillea.
turn((0,0,0), [(0,0),(9,0),(10,3),(10,6),(16,15),(16,21),(11,26),
                (12,29),(14,29),(14,32),(10,32),(0,28)], 'd47349', 'Limewash', 24)
for i in (-1,1):
    tube([(i*(12+7*sin(pi*j/10)),17+j*1.2,0) for j in range(11)], 1.5, 'db7946', 'Limewash')
for i in range(28):
    a = i*2.4
    tip = radial(a)*rng.uniform(9,26)+up*rng.uniform(34,56)
    tube([up*28,tip], .59, '5a7021', 'Bloom', 3)
    for j in range(5):
        pos = up*28+(tip-up*28)*(.43+.135*j)
        d = radial(a+2.4*j)
        def leaf(u,v):
            return pos+d*11*v+d.cross(up)*sin(pi*v)*(u-.5)*7+up*(sin(pi*v)*3-4*v), .64+.36*v, (u,v)
        surface(1,4,leaf,rng.choice(['55851d','446d1d','377535']), 'Bloom')
    for j in range(4):
        oval(tip+radial(j*2.4)*3+up*j, (3.7,3,3.5), rng.choice(['ec1878','fa5793','c50a60']), 'Bloom', 6)
emit('Amphora')

bpy.ops.export_scene.gltf(filepath=str(out/'riviera.glb'), export_format='GLB',
                          export_vertex_color='ACTIVE', export_all_vertex_colors=True,
                          export_yup=True, export_cameras=False, export_lights=False)
