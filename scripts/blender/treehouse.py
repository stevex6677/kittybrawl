"""Blender 5.3. Run with -b --factory-startup --python-exit-code 1 --python scripts/blender/treehouse.py.
Centimetres, Y up, +Z toward the players. Store each reusable assembly in local coordinates.
"""
import bpy
import bmesh
from math import pi, tau, sin, cos, sqrt, atan2, exp
from mathutils import Vector, Euler
from pathlib import Path
from random import Random
import sys

bpy.ops.wm.read_factory_settings(use_empty=True)
public = Path(__file__).resolve().parents[2] / 'public'
out = public / 'models/treehouse'
out.mkdir(exist_ok=True, parents=True)
rng = Random(318)
rnd = rng.uniform
V = Vector
materials = {}
for name, rough, metal in [('Cedar', .8, 0), ('Copper', .39, .66), ('Slate', .8, 0),
                           ('Glass', .22, 0), ('Botany', .72, 0), ('Bark', .94, 0),
                           ('Heartwood', .87, 0), ('Iron', .55, .6)]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1,1,1,1)
    mat.roughness, mat.metallic = rough, metal
    materials[name] = mat

def rgb(code):
    return tuple((int(code[i:i+2],16)/255)**2.2 for i in (0,2,4))

verts, faces, attrs, surfaces = [], [], [], []
def vertex(p, uv, dye, light=1):
    x,y,z = p
    verts.append((x,-z,y))
    attrs.append((uv, tuple(min(1,c*light) for c in dye)+(1,)))
    return len(verts)-1

def face(ids, finish, smooth=False):
    faces.append(ids)
    surfaces.append((finish,smooth))

def emit(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    slots = list(dict.fromkeys(s for s,_ in surfaces))
    for s in slots:
        mesh.materials.append(materials[s])
    for poly,(s,smooth) in zip(mesh.polygons,surfaces):
        poly.material_index = slots.index(s)
        poly.use_smooth = smooth
    uv = mesh.uv_layers.new()
    tint = mesh.color_attributes.new('Tint','BYTE_COLOR','CORNER')
    for loop in mesh.loops:
        uv.data[loop.index].uv,tint.data[loop.index].color = attrs[loop.vertex_index]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.0001)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    for a in (verts,faces,attrs,surfaces):
        a.clear()

wood, beam, trim = 'ffddae','ac785b','fff4cf'
paint, copper, iron = '518d83','d4905b','453d36'

def board(center, size, dye=wood, bevel=.55, rot=(0,0,0), mat='Cedar', shade=1):
    """Chamfered ends, long-grain UVs, a narrow dark contact edge on the underside."""
    major = max(range(3),key=lambda i:size[i])
    a,b = (major+1)%3,(major+2)%3
    l,w,h = size[major]/2,size[a]/2,size[b]/2
    r = min(bevel,l*.47,w*.47,h*.47)
    basis = Euler(rot).to_matrix()
    start = V(center)
    tone = rgb(dye)
    u,v = rnd(0,1),rnd(0,1)
    rings = []
    for x,inset in [(-l,r*.72),(-l+r,0),(l-r,0),(l,r*.72)]:
        ring=[]
        for j in range(4):
            sa,sb = [(1,1),(-1,1),(-1,-1),(1,-1)][j]
            for k in range(2):
                side=(j+k)%2
                p=V((0,0,0))
                p[major]=x
                p[a]=sa*(w-(r if side==0 else inset))
                p[b]=sb*(h-(r if side==1 else inset))
                tint=(.72 if inset else 1)*(.67 if p[1]<0 else 1)
                ring.append(vertex(start+basis@p,(u+x/135,v+(p[a]+p[b])/96),tone,tint*shade))
        rings.append(ring)
    face(rings[0],mat)
    face(rings[-1],mat)
    for row,nxt in zip(rings,rings[1:]):
        for k in range(8):
            j=(k+1)%8
            face((row[k],row[j],nxt[j],nxt[k]),mat)

def sweep(path, radii, dye, mat='Copper', n=8, closed=False):
    path = list(map(V,path))
    normal=V((0,0,1))
    tone=rgb(dye)
    rings=[]
    for j,p in enumerate(path):
        axis=(path[min(j+1,len(path)-1)]-path[max(j-1,0)]).normalized()
        if abs(normal.dot(axis))>.98:
            normal=V((0,1,0)) if abs(axis.y)<.98 else V((1,0,0))
        b=axis.cross(normal).normalized()
        normal=b.cross(axis)
        radius=radii[j] if isinstance(radii,list) else radii
        ring=[]
        for i in range(n+1):
            t=tau*i/n
            point=p+radius*(cos(t)*normal+sin(t)*b)
            ring.append(vertex(point,(i/n,j/(len(path)-1)),tone))
        if rings:
            prev=rings[-1]
            for i in range(n):
                face((prev[i],prev[i+1],ring[i+1],ring[i]),mat,True)
        rings.append(ring)
    if not closed:
        face(rings[0][:-1],mat)
        face(rings[-1][:-1],mat)

def stud(x,y,z,r=.8,mat='Copper',tone=copper):
    sweep([(x,y,z),(x,y,z+r*.6)],[r,r*.76],tone,mat,8)

def arc(x,y,z,r,thick,tone=copper,angle=tau,mat='Copper'):
    count=32 if angle==tau else 20
    sweep([(x+cos(angle*i/count)*r,y+sin(angle*i/count)*r,z) for i in range(count+1)],
          thick,tone,mat,8,angle==tau)

def blade(origin, direction, width, bow, tone, n=4):
    o,d=V(origin),V(direction)
    lateral=V((-d.z,0,d.x)).normalized()
    dye=rgb(tone)
    for j in range(n+1):
        t=j/n
        w=width*(.04+.96*sin(pi*t)**.72)
        p=o+t*d+V((0,bow*sin(pi*t),0))
        for i in [-1,0,1]:
            k=vertex(p+i*w*lateral+V((0,abs(i)*w*.32,0)),(i*.5+.5,t),dye,
                     (.34+.78*t**.6)*(1.17 if not i else .89))
            if i!=-1 and j:
                face((k-4,k-3,k,k-1),'Botany',True)

def planter(x,y,z):
    board((x,y,z),(45,8,11),beam,1)
    for h in [-3,3]:
        board((x,y+h,z),(47,1.5,12),wood)
    for side in [-1,1]:
        board((x+17*side,y,z+5.8),(2.2,9,1),iron,.2,mat='Iron')
        stud(x+17*side,y,z+6.4)
    for i in range(42):
        a=i*2.4
        o=(x+rnd(-20,20),y+4,z+rnd(-4,4))
        blade(o,(cos(a)*8,rnd(-6,9),sin(a)*8),rnd(1.1,2.5),rnd(2,6),rng.choice(['426236','809342','304d24','73863d']))
    for i in range(13):
        o=V((x+rnd(-20,20),y+8+rnd(0,5),z+rnd(1,6)))
        tone=rng.choice(['f7e8c7','fbc46d','ec7355','d85138'])
        for j in range(6):
            a=j*tau/6
            blade(o,(cos(a)*2.1,.9+sin(a),sin(a)*1.9),.94,.4,tone,2)
        stud(*o,.85,'Botany','ef9e28')

# Lodge. A recessed sash on each side of a round-headed batten door.
board((0,34,-28),(222,70,54),beam,1)
board((0,-6,-16),(239,12,74),beam,1.4)
for j in range(10):
    board((0,3.6+7.25*j,0),(224,7.7,3),rng.choice([wood,'eac198','f2cca1']),.48,(-.105,0,0),
          shade=.72 if j in [0,8,9] else 1)
for s in [-1,1]:
    for x in [s*109,s*31]:
        board((x,36,2),(7,74,7),beam,.65)
        for y in [6,62]:
            board((x,y,2),(7.8,4,8),iron,.23,mat='Iron')
            for dx in [-2,2]: stud(x+dx,y,6,.63)
    x=69*s
    board((x,36,2),(44,38,5),'563828')
    for i in [-1,0,1]:
        for j in [-1,1]:
            board((x+i*11,37+j*7,4.6),(10.6,13.6,.8),'ffce85',.2,mat='Glass',shade=.88+.1*j)
    for side in [-1,1]:
        board((x+side*18,37,5),(3.5,32,5),trim)
        board((x+side*5.5,37,5.6),(1.25,30,2.2),trim,.24)
        board((x,37+side*15,5),(40,3,5),trim)
        xx=x+side*27
        board((xx,37,3),(13,33,3),'234a45')
        for k in range(9):
            board((xx,25+k*3,5),(10,3,1.6),paint,.3,(-.34,0,0))
        for dx in [-5.6,5.6]:
            board((xx+dx,37,5),(1.65,32,2),paint,.3)
        for dy in [24,50]:
            board((xx,dy,6),(13,1.75,1.25),iron,.2,mat='Iron')
            stud(xx+side*3,dy,6.7,.56)
    board((x,37,6),(37,1.45,2.4),trim,.3)
    board((x,55,5),(48,3,12),beam)
    board((x,56.8,5),(50,1.3,13),copper,.3,mat='Copper')
    planter(x,15,8)
    for i in range(4):
        board((s*(43+i*19),65,6),(5,7,17),beam,1)
    board((s*93,58,7),(28,4,5),beam,.6,(0,0,s*.73))
    # Fluted jambs and spring blocks.
    board((s*19,16,4),(5,32,8),beam)
    board((s*17,16,8),(1.6,32,1.8),wood)
    board((s*19,32,5),(7,3,9),wood)
    board((s*19,5,5),(7,8,9),beam)
for i in range(-4,5):
    h=32+sqrt(16.6**2-(abs(i)*3.6+1.65)**2)
    board((i*3.6,h/2,4.5),(3.53,h,3.4),paint,.26,shade=rnd(.78,1.08))
for r,t,c in [(19,3,beam),(16.7,.85,trim),(21.3,.85,wood)]:
    arc(0,32,6,r,t,c,pi,'Cedar')
for y in [10,25]:
    board((-11,y,7),(13,2.4,1),iron,.25,mat='Iron')
    for x in [-15,-10,-6]: stud(x,y,7.6,.6)
stud(11,18,6.8,2.4)
arc(11,16,9,2.3,.51)
stud(0,34,6.4,7,'Iron',iron)
arc(0,34,10.3,6,.85)
# Paw relief on the brass door escutcheon.
for x,y,r in [(0,32.7,2.6),(-3.3,35,1),(-1.25,37,1),(1.25,37,1),(3.3,35,1)]:
    stud(x,y,10.6,r)
board((0,1.5,9),(49,3,16),wood)
board((0,69,3),(232,6,9),beam)

def roof(origin,yaw,width,run,rise,columns,rows):
    """Stagger overlapping courses and clip the slate corners."""
    pitch=atan2(rise,run)
    basis=Euler((pitch,yaw,0)).to_matrix()
    length=sqrt(run**2+rise**2)
    def loc(x,y,z):
        return V(origin)+basis@V((x,y,z))
    def timber(p,size,dye,mat='Cedar'):
        board(loc(*p),size,dye,.5,(pitch,yaw,0),mat)
    timber((0,-2.4,length/2),(width,4,length),beam)
    for s in [-1,1]:
        timber((s*width/2,-1,length/2),(4.5,9,length+4),beam)
        timber((s*width/2,3.8,length/2),(5.6,1.4,length+4),copper,'Copper')
    timber((0,-2,length),(width+5,5.8,3),beam)
    timber((0,-2,length+1.8),(width+6,1.2,1.4),trim)
    step,cell=length/rows,width/columns
    for row in range(rows):
        for col in range(columns+row%2):
            start=(col-(row%2)*.5)*cell
            x1=max(0,start)-width/2+.15
            x2=min(width,start+cell)-width/2-.15
            end,back=(row+1)*step+rnd(.4,1.4),row*step-.6
            edge=rnd(.6,1.48)
            tone=rgb(rng.choice(['86503c','905940','89513c','783e30','99593c','794231']))
            u,v=rnd(0,1),rnd(0,1)
            for y in [-.45,1.3]:
                ring=[]
                for x,z in [(x1,back),(x1,end-edge),(x1+edge,end),(x2-edge,end),(x2,end-edge),(x2,back)]:
                    t=(z-back)/(end-back)
                    ring.append(vertex(loc(x,y+t*1.55,z),(u+z/48,v+x/48),tone,(.5+.64*t) if y>0 else .24))
                face(ring,'Slate')
                if y<0: lower=ring
            for k in range(6):
                face([ring[k-1],ring[k],lower[k],lower[k-1]],'Slate')
    sweep([loc(-width/2,-2,length+3),loc(width/2,-2,length+3)],1.35,copper,'Copper',10)

for sign in [-1,1]:
    roof((0,102,-32),0 if sign==1 else pi,244,43,31,24,8)
    for i in range(7):
        board((sign*110,73+4*i,-32),(4,4.3,68-i*9),beam,.3)
sweep([(-127,104,-32),(127,104,-32)],4.6,'916044','Copper',14)
for x in range(-120,121,24):
    sweep([(x-1,104,-32),(x+1,104,-32)],5.1,copper,'Copper',14)

# Front cross gable, glazed oculus and two layers of verge boards.
for j in range(15):
    board((0,59+j*3.9,3),(80-j*5.2,4,21),beam,.36)
for s in [-1,1]:
    roof((0,118,-5),s*pi/2,46,44,59,6,10)
    for z,w,c in [(18,5.8,beam),(21.5,1.8,trim)]:
        board((s*22,88.5,z),(80,w,3.6),c,.6,(0,0,-s*atan2(59,44)))
    board((s*19,63,15),(32,3.8,5),wood,.6,(0,0,-s*.53))
sweep([(0,119,-30),(0,119,21)],2.9,copper)
board((0,58,14),(91,5,6),wood)
stud(0,84,14,12.5,'Glass','ffc97c')
arc(0,84,21,12,2.3,beam,mat='Cedar')
arc(0,84,22,10.5,.8)
for j in range(4):
    board((0,84,22),(21,1,1.3),trim,.2,(0,0,j*pi/4))
stud(0,84,23,2.4)
# Copper flashing, staggered brickwork, capped flues.
board((78,100,-33),(27,6,28),'775044',1,mat='Copper')
for row in range(6):
    board((78,103+row*4.3,-33),(22,4.15,20),'8b674f',.55,mat='Slate')
    split=78-2*(row%2)
    for left,right in [(67,split),(split,89)]:
        board(((left+right)/2,103+row*4.3,-22.8),(right-left-.22,4,3),
              rng.choice(['9f6952','875343','70463a']),.45,mat='Slate')
board((78,128,-33),(27,4,25),'80685c',.9,mat='Slate')
for x in [72,84]:
    sweep([(x,130,-33),(x,137,-33),(x,139,-33)],[5,4.3,5.3],'995b41','Slate',14)
    sweep([(x,139,-33),(x,139.4,-33)],3.5,'29211f','Iron',14)
emit('Lodge')
roof((0,0,0),0,130,34,13,13,6)
emit('Awning')

def deck(w,d,depth,round_end=False):
    rows=round(d/13)
    step=d/rows
    for j in range(rows):
        z=(j+.5)*step-d/2
        seam=w*(.16 if j%2 else -.17)+rnd(-12,12)
        cuts=[-w/2,seam,w/2] if w>175 else [-w/2,w/2]
        for left,right in zip(cuts,cuts[1:]):
            start=len(verts)
            board(((left+right)/2,-depth/2,z),(right-left-.54,depth,step-.48),
                  rng.choice(['f1d2ae','ffe5bd','e6c097','f2cfa2']),.88,shade=rnd(.88,1))
            if round_end:
                for k in range(start,len(verts)):
                    x,negz,y=verts[k]
                    verts[k]=(x*sqrt(max(0,1-(2*negz/d)**2)),negz,y)
            for s in [-1,1]:
                x=right-6 if s==1 else left+6
                if round_end: x*=sqrt(1-(2*z/d)**2)
                sweep([(x,-.3,z),(x,.12,z)],1.02,'533e31','Iron',7)
    if not round_end:
        for side in [-1,1]:
            for x in [-w/2+9,w/2-9]:
                board((x,-depth*.52,side*d/2),(6.6,depth-.5,1.9),iron,.3,mat='Iron')
                stud(x,-depth*.56,side*d/2+1,1.45)
                for dx in [-2,2]:
                    board((x+dx,-depth*.52,side*d/2),(1,depth-.5,2.1),copper,.2,mat='Copper')

for name,w,d,h in [('Gallery',256,108,13),('Lookout',130,152,13),('Terrace',228,94,11),
                   ('Perch',104,104,11),('Launch',86,92,11)]:
    deck(w,d,h,name=='Perch')
    emit(name)

# One moving bridge tread. Keep its pins in the same draw.
board((0,0,0),(12,4.8,64),'ffdbac',.86)
for s in [-1,1]:
    z=s*26
    sweep([(0,2.35,z),(0,2.74,z)],1.85,'614c38','Cedar',8)
    sweep([(0,2.74,z),(0,3.2,z)],1.18,'bba78a','Cedar',6)
emit('Tread')

def oak(radius,height,cut):
    rings=[]
    count=64
    roots=[i*tau/8+rnd(-.14,.14) for i in range(8)]
    for j,t in enumerate([0,.04,.11,.21,.34,.52,.69,.84,.95,.995,1]):
        ring=[]
        for i in range(count+1):
            a=i*tau/count
            flute=.062*cos(a*8+sin(t*4))+.037*sin(a*17+t*4)+.018*cos(23*a-t*6)
            root=sum(exp(-42*(1-cos(a-b))) for b in roots)
            flare=(1-t)**7*(.1+.38*root)
            r=radius*(.96+flare+flute*(1-.54*t)-.08*sin(pi*t))
            x=r*cos(a)+radius*.032*sin(t*5)
            z=r*sin(a)+radius*.026*sin(t*8)
            light=(.42+.57*t**.35)*(1+flute*2.1)*(.72 if j==10 else 1)
            ring.append(vertex((x,t*height,z),(i/count*2,t*height/95),rgb('fff4e5'),light))
        if rings:
            for i in range(count):
                face([rings[-1][i],rings[-1][i+1],ring[i+1],ring[i]],'Bark',True)
        rings.append(ring)
    for a in roots:
        dr=rnd(.06,.24)
        path=[(cos(a+dr*t)*radius*(.7+.88*t),radius*(.58-.65*t**.6),sin(a+dr*t)*radius*(.7+.88*t)) for t in [0,.16,.42,.65,.88,1]]
        sweep(path,[radius*k for k in [.18,.22,.19,.14,.09,.04]],'e2d4bc','Bark',11)
    if cut:
        center=vertex((0,height,0),(.5,.5),rgb('fff4dd'))
        edge=[]
        for k in rings[-1]:
            x,z,y=verts[k]
            edge.append(vertex((x,height,-z),(.5+x/(2.14*radius),.5+z/(2.14*radius)),rgb('f3d8bc')))
        for i in range(count):
            face((center,edge[i],edge[i+1]),'Heartwood')

oak(44,150,False)
emit('Oak')
oak(37,36,True)
emit('Stump')

# Understorey: curved fern fronds, opposing leaflets and new shoots.
for j in range(9):
    a=j*2.4
    size=rnd(.76,1.23)
    def stem(t):
        return V((cos(a)*24*t,19*sin(t*2.4)+t*3,sin(a)*24*t))*size
    sweep([stem(k/8) for k in range(9)],.24,'707831','Botany',4)
    for k in range(2,11):
        t=k/11
        w=sin(t*pi)**.69
        for s in [-1,1]:
            angle=a+s*(1.2-t*.55)
            blade(stem(t),(cos(angle)*8*w,(2-t*4)*w,sin(angle)*8*w),1.56*w,.72,
                  rng.choice(['466523','6e9139','a0ad46','628234']),2)
emit('Fern')

# A crown is a single shared mesh. Each spray has several opposite pairs
# of leaves, with the shaded inner pairs filling the canopy from within.
for name,count,spread in [('Crown',68,1),('Distant',30,1.38)]:
    for i in range(count):
        a=i*2.39996
        y=rnd(-.75,1)
        r=sqrt(1-y*y)
        d=V((r*cos(a),y*.83,r*sin(a)))
        tip=d*rnd(.82,1.14)
        for j in range(3):
            for s in [-1,1]:
                t=.33+j*.256
                theta=a+s*rnd(.55,1.34)
                length=rnd(.21,.38)*spread
                direction=V((cos(theta)*length,rnd(-.09,.15)+y*.12,sin(theta)*length))
                tone=rng.choice(['d5db9c','a8c173','d4d697','8fae6a','c9da93'])
                origin=tip*t
                col=rgb(tone)
                light=(.36+.6*t)*(.79+.37*y)
                across=V((-sin(theta),.24,cos(theta)))*rnd(.095,.145)*spread
                mid=origin+direction*.46+V((0,.058,0))
                k=vertex(origin,(0,.5),col,.46*light)
                vertex(mid-across,(.4,0),col,.91*light)
                vertex(mid+V((0,.027,0)),(.4,.5),col,1.12*light)
                vertex(mid+across,(.4,1),col,.76*light)
                vertex(origin+direction,(1,.5),col,light)
                for tri in [(0,1,2),(0,2,3),(2,1,4),(2,4,3)]:
                    face(tuple(k+i for i in tri),'Botany',True)
    emit(name)

# Drooping whorls and small forked shoots, one shared conifer.
sweep([(0,0,0),(0,26,0),(2,99,1),(1,147,1)],[10,7,4,1],'d9c0a4','Bark',12)
for i in range(56):
    t=i/56
    a=2.4*i
    length=(1-t)**.73*rnd(41,57)+2
    height=54+91*t
    dx,dz=cos(a),sin(a)
    for j in range(4):
        f=j/4
        p=(dx*f*length,height+f*(17*t-13)-6*sin(f*pi),dz*f*length)
        for side in [-1,1]:
            theta=a+side*(1-f)*1.1
            size=length*(.5-.18*f)
            blade(p,(cos(theta)*size,(t-.35)*13+rnd(-4,4),sin(theta)*size),
                  size*.36,4,rng.choice(['456435','2c5337','5d7d40','3d632c']) if t<.8 else '739752',2)
emit('Pine')

# Lantern housing and the curved, riveted iron strap around the seesaw pivot.
board((0,-4.6,0),(10,1.4,10),iron,.32,mat='Iron')
for x in [-4,4]:
    for z in [-4,4]:
        board((x,0,z),(1.1,9,1.1),iron,.22,mat='Iron')
sweep([(0,4.3,0),(0,5.2,0),(0,6,0),(0,9,0)],[6.6,6.6,4.5,1.2],copper,'Copper',8)
sweep([(0,8.7,0),(0,10,0),(0,10.4,0)],[1.8,1.8,1],iron,'Iron',8)
emit('Cage')

board((0,-.8,0),(22,10.5,65),iron,1.3,mat='Iron')
for s in [-1,1]:
    board((8*s,4.52,0),(2.3,1,62),copper,.32,mat='Copper')
    for z in [-24,0,24]:
        sweep([(s*5,4,z),(s*5,5.8,z)],[1.9,1.45],copper,'Copper',6)
    stud(0,-1,s*32.6,4,'Copper')
emit('Saddle')

bpy.ops.export_scene.gltf(filepath=str(out/'park.glb'),export_format='GLB',export_vertex_color='ACTIVE',
                          export_all_vertex_colors=True,export_yup=True,export_cameras=False,export_lights=False)

# Optionally write an editable, packed asset library after the runtime export.
# The game binds textures separately, so it never downloads them twice.
def save_library(path):
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = .01
    scene.unit_settings.length_unit = 'CENTIMETERS'
    source = public / 'textures/treehouse'
    def image_node(nodes, name):
        node = nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(str(source / (name+'.webp')),check_existing=True)
        if not name.endswith('color'):
            node.image.colorspace_settings.name = 'Non-Color'
        return node

    for key,mat in materials.items():
        mat.use_nodes = True
        nodes,links = mat.node_tree.nodes,mat.node_tree.links
        shader = nodes.get('Principled BSDF')
        tint = nodes.new('ShaderNodeVertexColor')
        tint.layer_name = 'Tint'
        tint.location = (-880,480)
        output = tint.outputs['Color']
        if key in ['Cedar','Bark','Slate']:
            finish = 'bark' if key=='Bark' else 'cedar'
            color = image_node(nodes,finish+'-color')
            color.location = (-880,240)
            mix = nodes.new('ShaderNodeMixRGB')
            mix.blend_type = 'MULTIPLY'
            mix.inputs[0].default_value = 1
            mix.location = (-550,340)
            links.new(output,mix.inputs[1])
            links.new(color.outputs[0],mix.inputs[2])
            output = mix.outputs[0]
            normal = image_node(nodes,finish+'-normal')
            normal.location = (-880,-130)
            bump = nodes.new('ShaderNodeNormalMap')
            bump.location = (-540,-130)
            bump.inputs['Strength'].default_value = .62
            links.new(normal.outputs[0],bump.inputs['Color'])
            links.new(bump.outputs[0],shader.inputs['Normal'])
            if key=='Cedar':
                rough = image_node(nodes,'cedar-roughness')
                rough.location = (-880,-510)
                links.new(rough.outputs[0],shader.inputs['Roughness'])
        if key=='Glass':
            shader.inputs['Emission Color'].default_value=(1,.45,.1,1)
            shader.inputs['Emission Strength'].default_value=.6
        links.new(output,shader.inputs['Base Color'])

    world=bpy.data.worlds.new('Forest Grove')
    scene.world=world
    world.use_nodes=True
    env=world.node_tree.nodes.new('ShaderNodeTexEnvironment')
    env.location=(-580,240)
    env.image=bpy.data.images.load(str(source/'forest.hdr'))
    world.node_tree.links.new(env.outputs[0],world.node_tree.nodes['Background'].inputs['Color'])
    positions={'Lodge':(0,0,150),'Gallery':(0,-71,150),'Oak':(0,-60,0),
               'Awning':(270,35,98),'Lookout':(270,-20,0),'Terrace':(-270,-20,0),
               'Perch':(-270,160,0),'Launch':(-110,160,0),'Stump':(30,160,0),
               'Pine':(195,160,0),'Fern':(290,160,0),'Tread':(174,-180,0),
               'Saddle':(220,-180,0),'Cage':(265,-180,0),'Crown':(-76,58,241),
               'Distant':(71,58,233)}
    for obj in scene.objects:
        obj.location=positions[obj.name]
        if obj.name in ('Crown','Distant'):
            obj.scale=(67,67,67)
        obj.asset_mark()
    bpy.context.view_layer.objects.active=bpy.data.objects['Lodge']
    bpy.data.objects['Lodge'].select_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                space=area.spaces.active
                space.region_3d.view_location=(0,-14,112)
                space.region_3d.view_distance=690
                space.region_3d.view_rotation=Euler((1.02,0,.32)).to_quaternion()
                space.clip_end=8000
                space.shading.color_type='VERTEX'
                space.shading.show_cavity=True
                space.overlay.show_floor=False
    bpy.ops.file.pack_all()
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True)

if '--' in sys.argv:
    save_library(Path(sys.argv[sys.argv.index('--')+1]).resolve())
