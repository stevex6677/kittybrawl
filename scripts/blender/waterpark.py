"""Blender 5.3 -b --factory-startup --python scripts/blender/waterpark.py
Water Park asset library. Model in game cm (+Y up, +Z south), bake contact
shade into vertex dye, and export one shared mesh per surface per model.
"""
from math import sin, cos, pi, tau
from pathlib import Path
from random import Random
import bpy
import sys
from mathutils import Vector, noise
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from resort_mesh import finishes, surface, emit, tube, radial, up

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / 'public/models/waterpark'
out.mkdir(exist_ok=True, parents=True)
rng = Random(731)
rand = rng.uniform
finishes([('Karst', .93, 0), ('Leaf', .56, 0), ('Canvas', .84, 0),
                           ('Stripe', .8, 0), ('Steel', .31, .68), ('Gelcoat', .23, 0),
                           ('Enamel', .31, .15), ('Bark', .82, 0), ('Runout', .13, 0)])


def boulder(center, size, steps, color):
    """Split limestone, with sloped bedding and undercut tidal notches."""
    offset = Vector((rand(0, 90), rand(0, 90), rand(0, 90)))
    tilt = rand(-.36, .36)
    yaw = rand(0, tau)

    def sample(u, v):
        ring = sin(pi*v)**.62
        side = radial(tau*u)*ring
        h = -cos(pi*v)
        p = side+up*h
        bump = noise.fractal(p*1.55+offset, 1.1, 2, 4)
        shelf = h+.23*side.x
        fracture = max(0, cos(14*shelf+1.7*bump))**5
        radius = 1+.23*bump-.095*fracture+.07*sin(4*tau*u+yaw)
        world = Vector(center) + Vector((side.x*radius*size[0],
            (h+.13*bump+side.x*tilt)*size[1], side.z*radius*size[2]))
        dry = min(1, max(0, (world.y-2)/10))
        shade = (.32+.68*dry)*(1-.35*fracture+.17*bump)
        return world, shade, ((world.x+world.z*.37)/65, (world.y-world.z*.7)/65)
    surface(steps, steps//2, sample, color, 'Karst')


def plant(center, scale, count):
    # Curved, folded paddle leaves and red-orange heliconia bracts.
    for i in range(count):
        a = i*2.4 + center[0]
        d, w = radial(a), radial(a+pi/2)
        f = i/count
        length = rand(.72, 1.14)*scale
        width = length*rand(.091, .16)

        def sample(u, v):
            q = 2*u-1
            edge = sin(pi*v)**.72
            p = Vector(center) + length*(d*v*(.26+.75*f)+up*(v*(1.45-.3*f)-v*v*f))
            p += (w*q + up*(abs(q)*.45+q*sin(v*5+a)*.6))*width*edge
            return p, (.38+.62*v**.5)*(1.25 if q == 0 else 1), (u, v)
        surface(2, 5 if scale > 21 else 4, sample, rng.choice(['609328','437b24','94b52f','246139','317234']), 'Leaf')
    for i in range(3):
        d = radial(i*2.4)
        tip = Vector(center)+(d*.43+up*rand(.74, 1.07))*scale
        if scale < 20 and i > 0:
            continue
        tube([center, tip], scale*.014, '82a637', 'Leaf', 4)
        for j in range(4):
            p = tip+up*j*.064*scale
            tube([p, p+(d*(-1)**j+up)*scale*.08, p+(d*(-1)**j+up)*scale*.16],
                 lambda v: scale*(.004+.05*sin(pi*v)), 'ff4c13' if j < 3 else 'ffaf16', 'Leaf', 3)


plant((0, 0, 0), 29, 25)
plant((18, 0, 8), 17, 14)
plant((-16, 0, 9), 14, 12)
emit('Heliconia')

boulder((-4, 18, 1), (29, 37, 27), 32, 'fff9e9')
for i in range(9):
    r = rand(12, 21)
    p = radial(i*tau/9)*30
    boulder(p+up*rand(1, 10), (r, rand(11, 24), r*.89), 16, 'cec8b8' if i%3 else 'ffefcd')
plant((-5, 48, 0), 24, 21)
plant((17, 19, 16), 13, 13)
emit('Reef')

# Breakwater stacks with smaller, darker scree at the waterline.
for i in range(8):
    x = i*22-77 + rand(-3, 3)
    h = rand(14, 28) + 4 * cos(i*1.6)
    boulder((x, h*.47, rand(-7, 7)), (rand(16, 22), h, 21), 16, 'efe9d5')
    for sign in (-1, 1):
        boulder((x+rand(-7, 7), 0, sign*19), (14, rand(8, 15), 10), 10, 'bdbbaf')
    if i in (1, 4, 5):
        plant((x, h*1.11, 1), 20, 14)
emit('Jetty')

# Arching coconut palm. Each pinna has its own swept and twisted tip.
for i in range(16):
    a = i*2.4
    d, w = radial(a), radial(a+pi/2)
    span = rand(62, 82)*(1 if i > 3 else .7)
    lift = 1.48-i*.052
    hue = rng.choice(['62932a', '659329', '9cae38', '578227', '438332']) if i < 11 else '537221'

    def rachis(t):
        return span*(d*t+up*(lift*t-1.23*t*t))

    tube([rachis(j/10) for j in range(11)], lambda v: 1.45-v*1.26, 'a4ad40', 'Leaf', 4)
    for j in range(21):
        t = .09+j*.043
        for s in (-1, 1):
            width = rand(11, 17)*(.42+.65*sin(pi*t)**.65)
            root = rachis(t+rand(-.012, .012))

            def blade(u, v):
                p = root+(w*s*v+d*(v*(.52+.19*sin(j*2.4))+(.5-u)*.252*(1-v**2))-
                          up*(v*v*.63+u*v*.34))*width
                return p, (.58+.38*t+.28*v)*(1-u*.18), (u, v)
            surface(1, 2, blade, hue, 'Leaf')
emit('Crown')


def trunk(u, v):
    t = v*28
    r = 6+6*(1-v)**6 + sin(t*tau)*.63
    p = radial(u*tau)*r + up*v*145 + radial(.4)*(v*v*46)
    return p, .82+.17*cos(t*tau), (u, v)


surface(10, 112, trunk, 'ad8559', 'Bark')
emit('Trunk')

# Tensioned canvas gores. The scalloped valance and vent have sewn piping.
tube([(0, 0, 0), (0, 66, 0)], 1.32, 'ddc497', 'Enamel')
for i in range(10):
    def panel(u, v):
        edge = sin(pi*u)
        a = (i+u)*tau/10
        p = radial(a)*v*(42-edge*1.6)+up*(65-16*v+edge*v*1.6-3*sin(v*pi))
        return p, .83+.17*edge, (u, v)

    def hem(u, v):
        p = panel(u, 1)[0]
        return p-up*v*(3.2+3*sin(pi*u)), .92-v*.13, (u, v)
    finish = 'Stripe' if i%2 else 'Canvas'
    surface(8, 6, panel, 'fffaeb', finish)
    surface(8, 1, hem, 'fff5de', finish)
    tube([panel(0, j/6)[0] for j in range(7)], .38, 'fff2cd', 'Canvas', 4)
    tube([hem(j/8, 1)[0] for j in range(9)], .32, 'fff2cd', 'Canvas', 4)
    tube([(0, 34, 0), panel(0, .55)[0]], .51, 'ac8957', 'Enamel', 4)
    surface(6, 2, lambda u,v: (radial((i+u)*tau/10)*v*10+up*(68-4*v), 1, (u, v)),
            'fff7e4', finish)
tube([(0, 65, 0), (0, 69, 0), (0, 71, 0)], lambda t: 2.3*sin(pi*t), 'dac59b', 'Steel')
emit('Parasol')

# Fibreglass spiral flume. Rolled lips, bolted joints, cross-braced stanchions.
def path(t):
    # Straight lead-in and runout keep the stairs and outfall clear.
    if t < 0:
        return Vector((t*580, 164-112*t, -96))
    if t > 1:
        return Vector((57, 44-116*(t-1), (t-1)*550))
    a = t*tau*1.25-pi/2
    return radial(a)*(96-39*t) + up*(164-120*t)


def section(t, angle, r):
    tangent = (path(t+.001)-path(t-.001)).normalized()
    side = tangent.cross(up).normalized()
    return path(t)+r*(side*sin(angle)-side.cross(tangent)*cos(angle))


def course(v):
    return (v*186-18)/144


def shell(u, v):
    a = (u-.5)*3.95
    return section(course(v), a, 25), .83+.17*abs(2*u-1), (u, v)


surface(24, 186, shell, 'ffffff', 'Gelcoat')
for edge in (0, 1):
    tube([shell(edge, j/186)[0] for j in range(187)], 1.8, 'ffefda', 'Enamel')
for i in range(24):
    t = course(i/23)
    tube([section(t, (j/24-.5)*3.95, 25) for j in range(25)], 1.4, 'ffeacf', 'Enamel', 6)
    if i in (3, 6, 9, 12, 15, 18, 21):
        # Keep the first columns outboard of the second turn.
        p = path(t)-up*28
        if i <= 12:
            p += radial(t*tau*1.25-pi/2)*21
        base = Vector((p.x, -14, p.z))
        tube([base, p+up*3.5], 4.1, 'd1dbdd', 'Steel')
        tube([section(t, j*.1, 26.6) for j in range(-13, 14)], 1.6, 'd1dbdd', 'Steel')
        for s in (-1, 1):
            tube([p-up*26, section(t, s*1.19, 28)], 2, 'bfcfd3', 'Steel')
        tube([base, base+up*24], 7, '425269', 'Enamel')
# A shallow sheet of water seated just above the bottom of the chute.
def stream(u, v):
    a = (u-.5)*1.16
    return section(course(v), a, 23.3+.87*abs(u*2-1)), 1, (u, v)


surface(8, 186, stream, 'ffffff', 'Runout')
emit('Flume')

bpy.ops.export_scene.gltf(filepath=str(out/'resort.glb'), export_format='GLB',
                          export_vertex_color='ACTIVE', export_all_vertex_colors=True,
                          export_yup=True, export_cameras=False, export_lights=False)
