"""Run Blender -b --factory-startup --python scripts/blender/living_room.py.
Local furniture coordinates in cm: Y up, +Z towards the front of a seat.
Each asset is batched by surface finish; vertex dye keeps color variations cheap.
"""
import bpy
import bmesh
from math import sin, cos, pi, exp, tau
from mathutils import Vector, Euler
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / 'public/models/living-room'
out.mkdir(exist_ok=True)
finishes = {}
for name, roughness in [('Linen', .97), ('Wood', .51), ('Glaze', .27), ('Foliage', .62), ('Weave', .84),
                        ('Brass', .32), ('Walnut', .52), ('Shade', .87), ('Enamel', .43), ('Voile', .96), ('Pile', .95)]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1, 1, 1, 1)
    mat.roughness = roughness
    finishes[name] = mat

verts, faces, colors, uvs, slots = [], [], [], [], []

def rgb(hexcode):
    return tuple((int(hexcode[i:i+2], 16)/255)**2.2 for i in (0, 2, 4))

def grid(nx, ny, point, color, finish='Linen', width=1, height=1):
    """point(u,v) returns a point and a small amount of baked crevice shading."""
    start = len(verts)
    dye = rgb(color)
    for j in range(ny+1):
        for i in range(nx+1):
            u, v = i/nx, j/ny
            (x, y, z), ao = point(u, v)
            verts.append((x, -z, y))
            colors.append((*[min(1, c*ao) for c in dye], 1))
            uvs.append((u*width/120, v*height/90))
            if i and j:
                k = start + j*(nx+1) + i
                faces.append((k-nx-2, k-nx-1, k, k-1))
                slots.append(list(finishes).index(finish))

def emit(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for mat in finishes.values():
        mesh.materials.append(mat)
    for p, slot in zip(mesh.polygons, slots):
        p.material_index = slot
        p.use_smooth = True
    uv = mesh.uv_layers.new()
    tint = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for loop in mesh.loops:
        uv.data[loop.index].uv = uvs[loop.vertex_index]
        tint.data[loop.index].color = colors[loop.vertex_index]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.001)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for a in (verts, faces, colors, uvs, slots):
        a.clear()

def tube(points, radius, color, finish='Linen', sides=5):
    path = list(map(Vector, points))
    frames = []
    normal = Vector((0, 1, 0))
    for i, p in enumerate(path):
        t = (path[min(i+1,len(path)-1)] - path[max(i-1,0)]).normalized()
        if abs(t.dot(normal)) > .99:
            normal = Vector((1, 0, 0)) if abs(t.x)<.8 else Vector((0,0,1))
        side = t.cross(normal).normalized()
        normal = side.cross(t)
        frames.append((normal, side))
    def sample(u,v):
        i = round(v*(len(path)-1))
        a, b = frames[i]
        return path[i] + radius*(a*cos(tau*u)+b*sin(tau*u)), 1
    grid(sides, len(path)-1, sample, color, finish)

def cushion(center, size, radius, color, bulge=0, tilt=(0,0,0), finish='Linen', tuft=False):
    """Six welded beveled panels. Edge gathers and tuft depressions stay local."""
    half = Vector(size)*.5
    rot = Euler(tilt).to_matrix()
    for axis in range(3):
        a, b = (axis+1)%3, (axis+2)%3
        for sign in (-1,1):
            def panel(u,v):
                # Concentrate rings at the rolled edges of the upholstery.
                s,t = -cos(pi*u), -cos(pi*v)
                p = Vector((0,0,0))
                p[axis], p[a], p[b] = sign*half[axis], s*half[a], t*half[b]
                q = Vector(max(-h+radius,min(h-radius,x)) for h,x in zip(half,p))
                pos = q + (p-q).normalized()*radius
                loft = (1-s*s)*(1-t*t)
                fold = (sin(s*25+t*3)+sin(t*22+s*6)) * exp(-loft*6)
                depth = 0
                if tuft and axis==2 and sign>0:
                    depth = sum(exp(-((s-i)**2*62+(t+.05)**2*26)) for i in (-.46,0,.46))
                pos[axis] += sign*(bulge*(loft**.55)*(1+fold*.42)-depth*2.5)
                # Compression folds fan out from the stitched edges.
                crease = 0
                if bulge and axis == (2 if size[1] > size[2] else 1):
                    wave = (s*34 + 2.1*sin(s*14) + t*4 + center[0]*.4)
                    crease = exp(-loft*5)*(.48+.45*cos(t*8+s*6))*max(0,cos(wave))**3
                    pos[axis] -= sign*bulge*.57*crease
                shade = (1-.18*crease)*(1-.38*depth) * (.79+.21*loft**.3 if bulge else 1)
                return rot @ pos + Vector(center), shade
            n = 4 if finish in ('Walnut','Enamel') else 6
            if bulge:
                n = 24 if size[0] > 80 and axis == (2 if size[1] > size[2] else 1) else 12
            grid(n,n,panel,color,finish,size[a],size[b])
            if finish == 'Walnut':
                # Use physical distances along the board despite the denser bevel rings.
                for j in range(n+1):
                    for i in range(n+1):
                        s = (1-cos(pi*i/n))*half[a]
                        t = (1-cos(pi*j/n))*half[b]
                        if half[b] > half[a]:
                            s,t = t,s
                        uvs[-(n+1)**2+j*(n+1)+i] = (s/120,t/90)

def welt(cx,cy,cz,w,d,rad,color):
    pts=[]
    for k in range(4):
        for i in range(6):
            angle = pi/2*(k+i/5)
            pts.append((cx+(1 if k in (0,3) else -1)*(w/2-rad)+rad*cos(angle),
                        cy,cz+(1 if k<2 else -1)*(d/2-rad)+rad*sin(angle)))
    tube(pts+[pts[0]],.63,color)

def pillow(center, side, dye):
    rotation = Euler((-.29, -side*.55, side*.18)).to_matrix()
    def face(u,v,sign):
        s,t = u*2-1,v*2-1
        fill = ((1-s*s)*(1-t*t))**.55
        wrinkle = (sin(s*26+t*3)+sin(t*19+s*2))*exp(-5*fill)
        p = Vector((s*(19+2*t*t), t*(18+3*s*s), sign*fill*(12+wrinkle*5)))
        return rotation @ p + Vector(center), .72+.28*fill+.09*wrinkle
    for sign in (-1,1):
        grid(22,20,lambda u,v:face(u,v,sign),dye,'Linen',42,42)
    for i in (0,1):
        for along in (False,True):
            tube([face(t/12,i,1)[0] if along else face(i,t/12,1)[0] for t in range(13)],.46,dye)

def seating(sofa):
    w,d,arm,n,seat = (368,144,20,3,46.55) if sofa else (156,140,19,1,44.55)
    base,cloth,trim = ('4d6960','759487','809481') if sofa else ('ac8967','dec6a4','f2d8b3')
    back = -d/2
    inner = (w-2*arm)/n
    for i in range(n):
        # Individual back panels form a recessed stitched joint.
        x = (i-(n-1)/2)*w/n
        cushion((x,54,back+7),(w/n-.55,79,14),4,base,1.05)
        # Piping along the outside of each upholstered back section.
        half_w = w/n/2-4
        tube([(x-half_w,20,back-.15),(x-half_w,87,back-.15),
              (x-half_w+1,90,back-.15),(x,90,back-.62),(x+half_w-1,90,back-.15),
              (x+half_w,87,back-.15),(x+half_w,20,back-.15)],.6,trim)
    cushion((0,25,back-1),(w-8,5,3),1,'704125',finish='Wood')
    for i in range(n):
        x = (i-(n-1)/2)*inner
        cushion((x,(26+seat-1.6)/2,16),(inner-.6,seat-27.6,d-32),7,cloth,1.6)
        welt(x,seat-6,16,inner-1,d-32,8,trim)
        # Three independently stuffed, button-tufted back pillows.
        cushion((x,69,back+24),(inner-1.4,55,19),8,cloth,3,(-.105,0,.012*sin(i*4+2)),tuft=True)
    for side in [-1,1]:
        x = side*(w-arm)/2
        cushion((x,41,12),(arm-1,39,d-24),7,base,1.3)
        welt(x,54,12,arm-1,d-24,7,trim)
        if not sofa and side<0:
            continue
        # Corner pillows splay toward the center of the couch.
        pillow((side*(w/2-arm-23),seat+19,back+48),side,'ca7046' if side>0 else 'dda548')
    if sofa:
        # Soft throw runs over the crown and down the rear, with woven stripes and fringe.
        def blanket(u,v):
            x = 102+(u-.5)*(77-6*v)+6*sin(v*4+u)
            fold = (2.6*sin(u*24+v*3+.66*sin(u*9))+1.4*sin(u*44-v*2)
                    +.63*sin(69*u+5*v))*(.78+.46*v)
            a = pi*min(1,v/.43)
            y = 90+sin(a)*15+fold*.65-max(0,v-.43)*85+v*(5*sin(u*6)+5*u)
            z = back+17+cos(a)*26+fold
            return (x,y,z),.86+fold*.052
        for lo,hi,c in [(0,.84,'f1d8af'),(.84,.865,'995437'),(.865,.9,'e8c99d'),(.9,.965,'a65b40'),(.965,1,'f8deb6')]:
            grid(64,max(2,round((hi-lo)*42)),lambda u,v:blanket(u,lo+(hi-lo)*v),c,'Linen',76,110*(hi-lo))
        for v in (.793,.814,.927,.977):
            tube([blanket(i/64,v)[0] for i in range(65)],.48,'7b4029' if v<.84 else 'ffe3b7')
        for i in range(46):
            (x,y,z),_=blanket(i/45,1)
            tube([(x,y,z),(x+.65*sin(i),y-2.5,z-.5),(x+1.2*sin(i),y-6-1.2*cos(i),z-.7)],.46,'e5c599')
    emit('Sofa' if sofa else 'Chair')

seating(True)
seating(False)

# Drawn curtains, tied in at the waist, with free pleats and a weighted hem.
for side in [-1,1]:
    def drape(u,v):
        gather = exp(-((v-.62)*8)**2)
        a = tau*(u*5.5+.115*sin(v*6+u*4)+.06*sin(u*11+side*3*v))
        pinch = sin(47*v+6*u)*exp(-((v-.62)*11)**2)
        x = side*(87+gather*7+(u-.5)*(36+v*10-25*gather))
        wave = sin(a)+.25*cos(2*a)
        y = 80-223*v+v**6*(wave*2.2+1.6*sin(u*7))+1.8*pinch
        z = 12+wave*(4.6-2.8*gather)+3*v+pinch
        return (x,y,z),.76+.23*sin(a)
    grid(62,42,drape,'ba6544','Linen',68,222)
    for u in (0,1):
        tube([drape(u,i/42)[0] for i in range(43)],.65,'df9369')
    for v in (.05,.972,1):
        tube([drape(i/62,v)[0] for i in range(63)],.58,'d4875c')
    for strand in (-1,1):
        tube([(side*(94+12*cos(tau*i/36)),-56+strand*.85+2*cos(tau*i/36),
               14+4.2*sin(tau*i/36)) for i in range(37)],.95,'e2b577','Weave')
    for k in range(2):
        end = (side*(97+k*4),-70-5*k,20)
        tube([(side*94,-56,18),(side*97,-61,20),end],.84,'d9aa68','Weave')
        for j in range(8):
            tube([end,(end[0]+2*cos(j*tau/8),end[1]-9,end[2]+2*sin(j*tau/8))],.67,'eac485','Weave')
    # Soft transparent batiste layer behind each tied linen panel.
    def voile(u,v):
        a = tau*(4*u+.045*sin(v*6+u*4))
        x = side*(53+28*u+6*v+4*sin(v*pi))
        return (x,77-219*v+v**8*sin(a),6.7+1.94*sin(a)),.87+.12*sin(a)
    grid(40,18,voile,'fff4dd','Voile',50,220)
    for i in range(6):
        x=side*(72+6*i)
        tube([(x,80+3*cos(tau*j/12),6+4*sin(tau*j/12)) for j in range(13)],.6,'b88440','Wood')
emit('Curtains')

def vessel(profile, color, rib=0):
    def sample(u,v):
        h,r=profile[round(v*(len(profile)-1))]
        r += rib*sin(24*tau*u)
        return (r*cos(tau*u),h,r*sin(tau*u)),.92+.08*sin(24*tau*u)
    grid(96 if rib else 24,len(profile)-1,sample,color,'Glaze')

def leaves(base, count, length):
    for i in range(count):
        angle=i*2.399
        rad=Vector((cos(angle),0,sin(angle)))
        tang=Vector((-sin(angle),0,cos(angle)))
        up=Vector((0,1,0))
        stem = Vector((0,base,0))
        start=stem+length*(rad*(.22+.24*sin(i*4)**2)+up*(.5+i/count))
        tube([stem,(start+stem)*.5-rad*.8,start],length*.026,'577039','Foliage')
        def leaf(u,v):
            t=2*u-1
            width=sin(pi*v)**.68*(1+.2*sin(v*5))
            curve=.52*sin(v*pi)-v*(.55-i/count*.8)+abs(t)*width*.15
            point=start+length*(rad*v+tang*(t*width*.37)+up*curve)
            return point, (.69+.3*v+.2*abs(t)) if abs(t)>.01 else 1.42
        grid(6,9,leaf,['496e35','365e38','779140','456c3b'][i%4],'Foliage')

leaves(12,15,8.4)
emit('Pothos')
leaves(39,24,24)
emit('Palm')
vessel([(0,6),(2,8),(9,12),(16,12.5),(22,10),(26,5),(33,4),(34,4.6),(34,3),(28,2.6)],'e3c398',.36)
for i in range(8):
    a=i*2.399
    tip = Vector((18*cos(a),68+11*sin(i*1.7),13*sin(a)))
    root=Vector((0,30,0))
    tube([root,tip],.42,'88613a','Weave')
    for j in range(9):
        p=tip.lerp(root,.43*j/9)
        tube([p,p+Vector((4*sin(j*3.7),8,4*cos(j*3.7)))],1.0,'dfa865','Weave')
emit('Vase')

# Coffee table lower shelf: handwoven bin and three cloth-bound art books.
for i in range(8):
    welt(60,1+i*2,0,56,40,6,'b5834e' if i%2 else 'd2a568')
for side in (-1,1):
    for i in range(12):
        x=37+4.1*i
        tube([(x,0,side*20),(x,16,side*20)],.75,'a77148','Weave')
    for i in range(8):
        z=-14+i*4
        tube([(60+side*28,0,z),(60+side*28,16,z)],.75,'a77148','Weave')
cushion((60,1,0),(54,2,38),.8,'7e5331',finish='Weave')
for i,c in enumerate(['4d736c','b35531','e4b855']):
    for h,dy,color in [(3.6,1.8,c),(2.4,1.8,'f1dbbd')]:
        cushion((-58+3*i,dy+3.6*i,4),(44-i*3+(h<3)*.25,h,32-i*2+(h<3)*.25),
                .45,color,tilt=(0,.15*cos(i*3),0),finish='Weave')
emit('Shelf')

# Turned stoneware lamp with an open pleated linen shade and brass hoops.
def lathe(origin, profile, dye, finish, n=32, flutes=0, amount=0):
    def surface(u,v):
        h,r = profile[round(v*(len(profile)-1))]
        rib = cos(flutes*tau*u) if flutes else 0
        r += amount*rib
        p = Vector(origin)+Vector((r*cos(tau*u),h,r*sin(tau*u)))
        return p, .87+.13*rib
    grid(n,len(profile)-1,surface,dye,finish,profile[0][1]*tau,profile[-1][0]-profile[0][0])

def hoop(center,r,tint,finish='Brass',radius=.42):
    x,y,z=center
    tube([(x+r*cos(tau*i/36),y,z+r*sin(tau*i/36)) for i in range(37)], radius,tint,finish)

lathe((0,0,0),[(0,7),(1,8),(3,8.4),(7,9.5),(12,9.2),(15,7.8),(18,4.9),(19,3),(20,3)],
      '688076','Glaze',72,18,.24)
lathe((0,0,0),[(19,3.5),(21,3.5),(22,1.5),(29,1.5)],'c08c45','Brass')
lathe((0,0,0),[(22,17),(23,17),(40,11.8),(41,11.8)],'ffe2ae','Shade',96,48,.64)
for y,r in [(1,8.1),(21,3.5),(22,17.6),(41,12.4)]:
    hoop((0,y,0),r,'b38045')
for i in range(3):
    a = i*tau/3
    tube([(0,30,0),(11.9*cos(a),40,11.9*sin(a))],.23,'ae8b5c','Brass')
lathe((0,0,0),[(26,1.6),(29,3),(32,4.2),(35,3),(36,0)],'fff9cd','Shade')
emit('Lamp')

# Walnut credenza. The two fluted doors stand proud of the open audio bay.
def timber(p,size,r=1.1,dye='ffb376'):
    cushion(p,size,r,dye,finish='Walnut')

for y in (18,70):
    timber((0,y,0),(368,4,74),1.65)
for side in (-1,1):
    for x in (60,181):
        timber((side*x,44,0),(4,49,70))
    timber((121*side,44,30),(118,48,6),1,'713c25')
    def tambour(u,v):
        phase=u*24*tau
        ridge=(.5-.5*cos(phase))**.5
        return (121*side+116*(u-.5),20.5+47*v,33+3.3*ridge),.43+.57*ridge
    grid(144,3,tambour,'ffc58d','Walnut',116,48)
    x = side*70
    tube([(x,35,34),(x,35,40),(x,53,40),(x,53,34)],1.1,'d6ae68','Brass',8)
timber((0,44,-33),(115,48,3),1,'45281d')
timber((0,43,0),(116,3,69))
for y in (21,45):
    cushion((-18,y+7,12),(66,14,42),1,'242326',finish='Weave')
    for x in (-43,7):
        tube([(x,y+7,32),(x,y+7,35)],3.3,'ba935d','Brass',14)
    grid(1,1,lambda u,v:((-32+26*u,y+6+3*v,33.2),1),'ffb762','Shade')
for i in range(8):
    h=33+5*sin(i*2)
    cushion((19+i*4.8,44.5+h/4,16),(4.4,h/2,32),.55,
            ['59372b','a78c5f','254642','9c5135'][i%4],finish='Weave')
emit('Console')

# Coffee table rails and a continuous inset metal bead around the glass.
for side in (-1,1):
    timber((0,-2.8,61*side),(288,5.6,22),1.8,'ffcb91')
    timber((133*side,-2.8,0),(22,5.6,100),1.6,'ffcb91')
    tube([(-123,-.1,side*51.6),(123,-.1,side*51.6)],.62,'b98649','Brass')
    tube([(side*123.6,-.1,-52),(side*123.6,-.1,52)],.62,'b98649','Brass')
    for sx in (-1,1):
        lathe((sx*132,0,side*61),[(-.2,1.6),(.05,1.6),(.1,0)],'c49656','Brass',12)
emit('Rails')

# Cat tower with an actual recessed circular opening. A square-to-circle
# annulus leaves a cutout instead of painting a black disk on the cubby.
def fleece(p,size,r,color='e1ccb0',loft=0):
    cushion(p,size,r,color,loft,finish='Pile')

timber((0,4,0),(95,8,84),2)
fleece((0,9,0),(93,4,82),1.8)
for x in (-39,9):
    fleece((x,31,-8),(4,40,44),1.6,'b79b7c')
fleece((-15,31,-29),(48,40,3),1,'624638')
fleece((-15,13,-7),(46,4,40),1.8,'805f4c')
fleece((-15,51,-7),(55,6,49),2.6)
def opening(u,v):
    a=tau*u
    radius=14+v*(min(25/max(.001,abs(cos(a))),18/max(.001,abs(sin(a))))-14)
    return (-15+radius*cos(a),30+radius*sin(a),15),.68+.3*v
grid(64,3,opening,'dbbf99','Pile',100,18)
grid(48,2,lambda u,v:((-15+14*cos(u*tau),30+14*sin(u*tau),15-v*6),1-.82*v),
     '94765e','Weave')
tube([(-15+14.4*cos(tau*i/48),30+14.4*sin(tau*i/48),15.2) for i in range(49)],
     1.45,'eed6b0','Pile',7)

# Wound rope columns. Darker valleys follow a helix around the full post.
def rope_post(x,y,z,h,r):
    def rope(u,v):
        phase=tau*(v*round(h/1.55)-u)
        radius=r+.38*cos(phase)
        return (x+radius*cos(tau*u),y+v*h,z+radius*sin(tau*u)),.77+.22*cos(phase)
    grid(18,round(h/1.55)*3,rope,'cea77e','Weave',r*tau,h)
    for end in (y+1,y+h-1):
        hoop((x,end,z),r,'755135','Wood',1.15)

for args in [(22,10,-12,58,8.8),(-18,53,-13,51,8),(9,70,-6,64,8.8)]:
    rope_post(*args)

for x,h,z,w,d in [(15,69,-5,55,51),(-16,105,-10,51,46)]:
    timber((x,h-1,z),(w,5,d),2)
    fleece((x,h+2,z),(w-1,4,d-1),1.8,'f0d9b3',1.3)
lathe((-22,0,20),[(53,0),(55,9),(60,15),(66,18),(69,19)],'b58a65','Pile')
hoop((-22,69,20),19,'edce9c','Pile',2)
lathe((8,0,-6),[(131,0),(132,26),(136,26),(137,0)],'966041','Wood')
def nest(u,v):
    a,b=tau*u,tau*v
    folds=.55*sin(a*25+.6*cos(b))+.35*cos(a*12)
    r=23+(7.5+folds)*cos(b)
    return (8+r*cos(a),139+(7+folds)*sin(b),-6+r*sin(a)),.72+.20*cos(b)+folds*.12
grid(84,14,nest,'f6e4c7','Pile',146,47)
lathe((8,0,-6),[(136,18),(140,13),(141,7),(139,0)],'b99373','Pile')
emit('Tower')

rope_post(-12,11,-2,74,11.7)
emit('Post')

# Folded leaf blades arch away from the central timber partition.
for side in (-1,1):
    for k,x in enumerate([-45,-22,0,22,45]):
        for i in range(8):
            seed = (k*8+i)*2.399+side
            spread = .5+.5*sin(seed)
            h = (41-21*spread)*(1+.13*cos(seed*4)+.1*sin(k*7))
            def blade(u,v):
                t = 2*u-1
                width = (3.2+.8*sin(seed*7))*sin(pi*(.12+.88*v))**.72
                bend = (6+11*spread)*v**1.7
                twist = seed+.9*v
                px = x+(3+bend)*cos(seed*3)+t*width*cos(twist)
                py = 33+v*h+spread*8*sin(pi*v)+abs(t)*width*.43
                pz = side*(9+bend*(.1+.9*sin(seed*3)**2)+t*width*sin(twist))
                return (px,py,pz), (.32+.74*v**.6)*(1.38 if t==0 else .9+.13*abs(t))
            grid(4,8,blade,['67853d','48672e','8c9e49','365731','507740'][(i+k)%5],'Foliage')
emit('Planter')

# Fixed tonearm and controls. The platter rotates separately in the game.
lathe((17,7,-12),[(0,3.4),(1,3.4),(1.4,2.2),(5,2.2),(5.5,0)],'64615b','Brass')
tube([(17,12,-17),(17,12,-11),(16,11,1),(15,11,3),(8,10,7)],.64,'ded4bc','Brass',10)
cushion((17,12,-16),(4,4,4),.7,'575453',finish='Brass')
cushion((8,10,7),(5,2,2.8),.35,'37332c',tilt=(0,.53,0),finish='Brass')
for x in (-19,18):
    lathe((x,7,15),[(0,2.3),(1.6,2.3),(2,2),(2,0)],'d5aa69','Brass',18)
emit('Tonearm')

# The window is inset 9 cm, with a stepped lip around each of the six lights.
def enamel(p,size,r=.5,dye='f9eed8'):
    cushion(p,size,r,dye,finish='Enamel')

for side in (-1,1):
    enamel((72*side,0,-4),(4.5,138,11),.8)
    enamel((0,67*side,-4),(144,4.5,11),.8)
    enamel((0,23*side,-6.1),(142,2.6,5.5),.52)
    enamel((0,23*side,-3.3),(142,1.3,1.5),.35)
    enamel((69.5*side,0,-6.6),(1.6,130,4.5),.5,'e4d6c0')
    for y in (-65,65):
        enamel((36*side,y,-6.6),(69,1.6,4.5),.5,'e4d6c0')
enamel((0,0,-5.4),(5.5,132,7.2),.7)
enamel((0,0,-1.6),(3.2,132,1.5),.45)
emit('Sash')

# Six floating fields set between full-length stiles and cross rails.
timber((0,111,.8),(103,221,1.4),.4,'946c50')
for side in (-1,1):
    timber((side*45,111,2.7),(13,220,3),.55,'ffc18e')
    for y,h in [(43,51),(109,57),(179,59)]:
        x = 21.2*side
        timber((x,y,2.1),(32.6,h,1.4),.5,'d99e73')
        timber((x,y,3),(26,h-7,2.1),1,'f2b688')
        for sign in (-1,1):
            timber((x+15.5*sign,y,3.1),(1.6,h,1.8),.52,'ffd2a0')
            timber((x,y+sign*(h/2-.75),3.1),(30,1.5,1.8),.52,'ffd2a0')
timber((0,111,2.65),(9,220,3),.5)
for y,h in [(9,16),(74.5,10.5),(143.5,10.5),(215,12)]:
    timber((0,y,2.7),(77,h,3),.5,'ffbf88')
emit('Door')

bpy.ops.export_scene.gltf(filepath=str(out/'interior.glb'), export_format='GLB',
                          export_vertex_color='ACTIVE', export_all_vertex_colors=True,
                          export_yup=True, export_cameras=False, export_lights=False)
