"""Cut the painted icons out of their green sheets and pack them for the game.

  python3 tools/art/cut.py SHEETS_DIR [--full DIR]

SHEETS_DIR holds sheet-01.jpg ... sheet-19.jpg, painted on plain bright green,
and any later replacements named in FIXES.
Writes web/art/<group>.webp (one packed picture a group, 128 px a cell) and
client/ui/pic-table.js, which says where each icon sits. --full also keeps the
cut pictures one by one, full size, to look at. Needs Pillow and numpy; the
game itself never runs this. To replace one sheet, swap the file and run again.
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter
CELL, PIC, COLS = 128, 122, 8
S={
1:(3,3,'hexfire bramble ward_shell soul_leech widdershins crow_murder crow_step evil_eye frailty'),
2:(3,3,'poppet broomstick wither cauldron familiar veil witching_hour grave_rise blood_price'),
3:(3,3,'silver_volley iron_trap tonic silver_stake blunderbuss powder_keg smoke_step cold_iron hunters_mark'),
4:(3,3,'quickdraw bolas bounty_brand holy_water caltrops flare spring_gun grapple deadeye'),
5:(3,3,'blood_mend covenant leechcraft doombolt cinders hellmouth cursed_mantle reckoning sin_eater'),
6:(3,3,'mirror siren_call lullaby pack bear white_hart lodestone waystep oath'),
7:(3,3,'cleansing sanctify bell_book serrated execute bloodletting challenge judgement standard'),
8:(3,2,'writ witchfinder ordeal hounds mastiff peregrine'),
9:(3,3,'hawthorn_wand rowan_rod thunderstone_rod blackthorn_staff crowfeather_staff moonshard_scepter bone_sickle hexed_sickle hagbone_reaper'),
10:(3,3,'hand_crossbow heavy_crossbow twinshot_crossbow moonsilver_repeater skyiron_arbalest silvered_saber wolfsbane_blade boar_spear saints_greatsword'),
11:(3,3,'patched_robe mothwing_shawl hexweave_robe briar_cloak starlit_vestments goatwool_robe pointed_hat hedge_hood owlfeather_hat'),
13:(3,3,'oilskin_coat rangers_leathers brigandine studded_jerkin moonsilver_mail sheepskin_coat tricorn feathercap plumed_hat'),
14:(3,3,'capotain trappers_cap miners_helm red_riding_boots hobnail_boots trackers_boots silvered_greaves crampons draught'),
15:(3,3,'hag_stone wolf_fang moon_locket rowan_charm hare_foot witch_bottle saints_finger matriarch_tooth broodstone'),
12:(3,3,'starwoven_hat sheepskin_cowl owlglass_hood shepherd_hood red_slippers hedgewalkers nightwalk_boots moonstep_boots felted_boots'),
16:(3,3,'hexed_fetish thorn_heart barrow_circlet hearthcoal winterstone mistbound canary mourning_brooch knucker_scale'),
17:(3,3,'hobs_ear pit_lamp timber stone herb ore hide gel dust'),
18:(3,2,'moonshard frostwort skyiron glowcap jet gold'),
19:(4,3,'c_witch c_hunter c_healer c_warlock c_hexguard c_siren c_druid c_purifier c_slayer c_templar c_inquisitor c_tracker'),
}
def blur(a,r): return np.asarray(Image.fromarray((np.clip(a,0,1)*255).astype('uint8')).filter(ImageFilter.MaxFilter(r)),float)/255
GREEN=set('briar_cloak hedge_hood rangers_leathers feathercap broodstone trackers_boots soul_leech cauldron widdershins gel herb hobs_ear blackthorn_staff'.split())
WARM=set('flare bounty_brand powder_keg cold_iron silver_stake blunderbuss cleansing sanctify judgement waystep ordeal doombolt cinders bell_book pit_lamp hearthcoal silver_volley poppet wither quickdraw holy_water caltrops iron_trap oath witchfinder thorn_heart barrow_circlet starwoven_hat hellmouth c_warlock mirror hexed_fetish miners_helm'.split())
COOL=set('lullaby veil ward_shell cinders crow_step familiar nightwalk_boots witching_hour'.split())
HAZE=set('moonsilver_mail cleansing sanctify judgement lullaby veil ward_shell flare waystep starlit_vestments'.split())
# light all round it: frame these by the glow, not by what is solid
GLOW=set('soul_leech hexfire flare bounty_brand sanctify judgement cleansing moonshard doombolt veil lullaby pit_lamp cinders ward_shell bell_book oath crow_step'.split())
def tidy(k,f,a,near):
    # light that spilled onto the green screen comes back yellow-green: give it back its own colour
    if k in GREEN: return f
    R,G,B=f[...,0],f[...,1],f[...,2]; soft=near|(a<0.97)
    lim=np.where(soft,(R+B)/2*1.05+3,999)
    if k in COOL: lim=np.where((R>B*1.3)&(R>90),np.maximum(lim*0,R*0.8+6),(R+B)/2*1.08+4)
    if k in WARM:
        warm=(R>B*1.25)&(R>70); lim=np.where(warm,np.where(soft,R*0.76+4,np.where(G>B*1.3,R*0.88+4,999)),lim)
    f=f.copy(); f[...,1]=np.minimum(G,lim)
    # a pale glow over green leaves a pink haze once the green is out: make it neutral
    if k in HAZE: f[...,1]=np.where(a<0.9,np.maximum(f[...,1],np.minimum(R,B)*0.98),f[...,1])
    return f
def matte(im):
    I=np.asarray(im.convert('RGB'),float); H,W,_=I.shape
    d=I[...,1]-np.maximum(I[...,0],I[...,2])
    bg=I[d>200]; B=np.median(bg,axis=0); d0=np.median(d[d>200])
    t=30; hi=d0*0.94
    a=1-np.clip((d-t)/(hi-t),0,1)
    # unmix the screen
    A=np.maximum(a,0.02)[...,None]
    F=np.where(a[...,None]<1,(I-(1-A)*B)/A,I); F=np.clip(F,0,255)
    # near the edge nothing is greener than it is anything else
    near=blur((a<0.9).astype(float),7)>0.5
    cap=np.maximum(F[...,0],F[...,2])
    lim=cap*1.06+4
    F[...,1]=np.where(near|(a<0.99),np.minimum(F[...,1],lim),F[...,1])
    a=np.where(a<0.05,0,a)
    return F,a,blur((a<0.6).astype(float),5)>0.5

# picture name -> the icon key the game uses, where it is not simply prefix + name
ODD={'broomstick':'ws-broom','silver_volley':'hs-volley','hunters_mark':'hs-mark','bounty_brand':'hs-brand','siren_call':'ws-call',
'cleansing':'hs-cleansing-light','witchfinder':'hs-witch-eye','lodestone':'stone','waystep':'recall','oath':'candle','shepherd_hood':'hg-shepherd-hood',
'wolf_fang':'tr-wolf-fang-cord','hare_foot':'tr-hares-foot','thorn_heart':'tr-thorn-mothers-heart','hearthcoal':'tr-hearthcoal-locket',
'mistbound':'tr-mistbound-brooch','canary':'tr-miners-canary','draught':'tr-healing-draught','mourning_brooch':'tr-mourning-brooch'}
WITCH=set((S[1][2]+' '+S[2][2]).split()); HUNTER=set((S[3][2]+' '+S[4][2]).split())
CW=set((S[5][2]+' mirror siren_call lullaby pack bear white_hart').split()); CH=set((S[7][2]+' '+S[8][2]).split())
WG=set((S[9][2]+' '+S[11][2]+' '+S[12][2]).split())-{'shepherd_hood'}; HG=set((S[10][2]+' '+S[13][2]+' '+S[14][2]).split())-{'draught'}
MAT='timber stone herb ore hide gel dust moonshard frostwort skyiron glowcap jet gold'.split()
def key(k):
    if k in ODD: return ODD[k]
    d=k.replace('_','-')
    if k in WITCH|CW: return 'ws-'+d
    if k in HUNTER|CH: return 'hs-'+d
    if k in WG: return 'wg-'+d
    if k in HG: return 'hg-'+d
    if k in MAT: return 'mat-'+d
    if k.startswith('c_'): return 'cr-'+k[2:]
    return 'tr-'+d
def group(k):
    if k in WITCH|CW: return 'witch'
    if k in HUNTER|CH: return 'hunter'
    if k in ('lodestone','waystep','oath','draught') or k.startswith('c_'): return 'both'
    if k in WG: return 'wgear'
    if k in HG|{'shepherd_hood'}: return 'hgear'
    return 'goods'

# drawn again later: these win over the same picture on an earlier sheet
FIXES={'sheet-20-fixes.jpg':(3,1,'caltrops bramble crow_murder')}
def cut(folder):
    """Every picture on every sheet, squared up around what is solid in it."""
    out={}
    sheets=[(f'sheet-{n:02d}.jpg',v) for n,v in S.items()]+list(FIXES.items())
    for name,(cols,rows,names) in sheets:
        f=os.path.join(folder,name)
        if not os.path.exists(f): print('no',f); continue
        F0,a,near=matte(Image.open(f)); H,W=a.shape
        for i,k in enumerate(names.split()):
            c,r=i%cols,i//cols; x0,x1=W*c//cols,W*(c+1)//cols; y0,y1=H*r//rows,H*(r+1)//rows
            F=tidy(k,F0[y0:y1,x0:x1],a[y0:y1,x0:x1],near[y0:y1,x0:x1]); A=a[y0:y1,x0:x1]
            m=A>(0.16 if k in GLOW else 0.45); ys=np.where(m.sum(1)>2)[0]; xs=np.where(m.sum(0)>2)[0]
            s=int(max(xs[-1]-xs[0],ys[-1]-ys[0])*1.05)+2; X0=(xs[0]+xs[-1])//2-s//2; Y0=(ys[0]+ys[-1])//2-s//2
            p=np.zeros((s,s,4)); u0,u1=max(X0,0),min(X0+s,x1-x0); v0,v1=max(Y0,0),min(Y0+s,y1-y0)
            p[v0-Y0:v1-Y0,u0-X0:u1-X0,:3]=F[v0:v1,u0:u1]; p[v0-Y0:v1-Y0,u0-X0:u1-X0,3]=A[v0:v1,u0:u1]*255
            # a glow that runs past the frame fades out instead of ending in a straight line
            e=np.minimum(np.arange(s),np.arange(s)[::-1])/(s*0.05); e=np.clip(np.minimum.outer(e,e),0,1); p[...,3]=np.where(p[...,3]<200,p[...,3]*e,p[...,3])
            out[k]=Image.fromarray(p.round().astype('uint8'),'RGBA')
    return out

def lift(p):
    """The game's buttons are dark: brighten a dark picture and give it a pale rim so it stands out."""
    a=np.asarray(p,float); al=a[...,3]/255; L=(a[...,0]*.3+a[...,1]*.59+a[...,2]*.11)/255
    lum=float((L*al).sum()/al.sum()); w=min(1,max(0,(0.40-lum)/0.16))
    if w<=0: return p
    a[...,:3]=255*(a[...,:3]/255)**(1-0.26*w)
    solid=Image.fromarray(((al>0.5)*255).astype('uint8')); r=max(3,p.width//60)
    rim=np.asarray(solid.filter(ImageFilter.GaussianBlur(r)),float)/255; rim=np.clip(rim*2.2,0,1)*0.75*w
    na=al+rim*(1-al); c=np.array([226,212,190.])
    a[...,:3]=(a[...,:3]*al[...,None]+c*(rim*(1-al))[...,None])/np.maximum(na,1e-3)[...,None]; a[...,3]=na*255
    return Image.fromarray(np.clip(a,0,255).round().astype('uint8'),'RGBA')

def main():
    root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..')
    pics={k:lift(p) for k,p in cut(sys.argv[1]).items()}
    if '--full' in sys.argv:
        d=sys.argv[sys.argv.index('--full')+1]; os.makedirs(d,exist_ok=True)
        for k,p in pics.items(): p.save(os.path.join(d,key(k)+'.png'))
    groups={}
    for k in pics: groups.setdefault(group(k),[]).append(k)
    os.makedirs(os.path.join(root,'web','art'),exist_ok=True)
    js=["// Written by tools/art/cut.py: do not edit by hand.","// Each group is one packed picture, web/art/<group>.webp, eight across.","/** @type {Record<string, string[]>} */","export const PIC_TABLE = {"]
    for g in ('both','witch','hunter','wgear','hgear','goods'):
        ks=groups.get(g,[]); rows=-(-len(ks)//COLS); at=Image.new('RGBA',(COLS*CELL,rows*CELL),(0,0,0,0)); o=(CELL-PIC)//2
        for i,k in enumerate(ks):
            at.paste(pics[k].convert('RGBa').resize((PIC,PIC),Image.LANCZOS).convert('RGBA'),((i%COLS)*CELL+o,(i//COLS)*CELL+o))
        f=os.path.join(root,'web','art',g+'.webp'); at.save(f,'WEBP',quality=62,alpha_quality=62,method=6)
        print(g,len(ks),round(os.path.getsize(f)/1024),'KB')
        js.append(f"  {g}: '{' '.join(key(k) for k in ks)}'.split(' '),")
    js.append('};\n'); open(os.path.join(root,'client','ui','pic-table.js'),'w').write('\n'.join(js))

if __name__=='__main__': main()
