#include "pipe.h"
#include "simd.h"
#define CELL_PAD 8
#define FASTEST 1400.0        /* m/s  sound at 1300 K plus gas at that speed: nothing in a pipe travels faster */
#define MAXVOL_ENDS 32
void net_init(PipeNet*N,double dt){__builtin_memset(N,0,sizeof*N);N->dt=dt;}

int net_add(PipeNet*N,double L,double D,double dxT,double g,double Tw,double T0,double y){
  int n=(int)(L/dxT+0.5),most=(int)(L/(FASTEST*N->dt));if(n<4)n=4;if(n>most)n=most;if(n<2)n=2;   /* no wave may cross more than one cell in a step */
  int s=N->nc?N->nc+1:0;                                       /* leave one gap cell */
  if(N->np>=MAXPIPE||s+n+CELL_PAD>=MAXCELL)return -1;
  Pipe*p=&N->p[N->np];p->s=s;p->n=n;p->L=L;p->D=D;p->A=p->Ae[0]=p->Ae[1]=PI*D*D/4;p->dx=L/n;p->g=g;p->open=1;p->wool=0;
  double dt=N->dt,cp=g*RG/(g-1);
  for(int i=s;i<=s+n+CELL_PAD;i++){                            /* the gap cell after this pipe, and a few more that fill up the last groups of four */
    int in=i<s+n;
    N->r[i]=PATM/RG/T0;N->m[i]=0;N->E[i]=PATM/(g-1);N->Y[i]=y*(PATM/RG/T0);
    N->g[i]=g;N->gm[i]=g-1;N->gi[i]=1/(g-1);N->k[i]=in?dt/p->dx:0;N->on[i]=(in&&i>s&&i<s+n-1)?1:0;
    N->kf[i]=in?dt*PIPE_FRICTION*0.5/D:0;
    N->kh[i]=in?dt*4/D*PIPE_HEAT*PIPE_FRICTION/8*cp:0;
    N->Tw[i]=Tw;N->ca[i]=p->A;N->al[i]=N->ar[i]=1;}
  N->nc=s+n;return N->np++;
}

int net_add_cones(PipeNet*N,int ns,const double*L,const double*D0,const double*D1,double dxT,double g,double Tw,double T0,double y){
  double sum=0;for(int k=0;k<ns;k++)sum+=L[k];int ip=net_add(N,sum,D0[0],dxT,g,Tw,T0,y);if(ip<0)return ip;
  Pipe*p=&N->p[ip];N->tapered=1;p->Ae[1]=PI/4*D1[ns-1]*D1[ns-1];
  for(int i=0;i<p->n;i++){double x0=i*p->dx,V=0,A[2]={0,0};    /* cell area = its volume over its length */
    for(int q=0;q<=20;q++){double x=x0+p->dx*q/20,s=0;int k=0;while(k<ns-1&&x>s+L[k])s+=L[k++];
      double d=D0[k]+(D1[k]-D0[k])*clampd((x-s)/L[k],0,1),a=PI/4*d*d;V+=a*(q==0||q==20?0.5:1)/20;if(q==0)A[0]=a;if(q==20)A[1]=a;}
    int j=p->s+i;double D=m_sqrt(4*V/PI),r=p->D/D;N->ca[j]=V;N->al[j]=A[0]/V;N->ar[j]=A[1]/V;N->kf[j]*=r;N->kh[j]*=r;}
  return ip;}

/* Unburned fuel is carried along by the mass flux. A simple first order step is enough. Runs before the density changes */
INL void fuel_step(PipeNet*restrict N,const int tap){
  const int n=N->nc;real*restrict X=N->X,*restrict w=N->W,*restrict f=N->F[4];const real*restrict r=N->r,*restrict x0=N->F[0],*restrict k=N->k;
  for(int i=0;i<=n;i++)w[i]=X[i]/r[i];
  for(int i=1;i<=n;i++){real a=w[i-1],b=w[i],m=x0[i];f[i]=m*(m>0?a:b);}
  for(int j=0;j<N->np;j++){const Pipe*p=&N->p[j];f[p->s]=(real)p->f[0][4];f[p->s+p->n]=(real)p->f[1][4];}
  if(tap){for(int i=0;i<n;i++)X[i]+=k[i]*(f[i]*N->al[i]-f[i+1]*N->ar[i])+(real)1e-18;}
  else for(int i=0;i<n;i++)X[i]+=k[i]*(f[i]-f[i+1])+(real)1e-18;
}

typedef struct{vec r,u,P,y,v;}Prim;                            /* density, speed, pressure, burned share and 1/density of four cells */
INL Prim prim_load(const PipeNet*N,int i){
  const vec r=vload(N->r+i),m=vload(N->m+i),ri=vset(1)/r,u=m*ri;
  return(Prim){r,u,vmax(vload(N->gm+i)*(vload(N->E+i)-vset(0.5)*m*u),vset(500)),vload(N->Y+i)*ri,ri};}
/* van Leer slopes of two quantities with one division: 2ab/(a+b) where both differences point the same way, else 0 */
INL void slopes(vec l0,vec w0,vec r0,vec l1,vec w1,vec r1,vec on,vec*s0,vec*s1){
  const vec a0=w0-l0,b0=r0-w0,a1=w1-l1,b1=r1-w1,ab0=a0*b0,ab1=a1*b1;const vmask m0=(vmask)(ab0>vset(0)),m1=(vmask)(ab1>vset(0));
  const vec d0=vsel(m0,a0+b0,vset(1)),d1=vsel(m1,a1+b1,vset(1)),t=on/(d0*d1);
  *s0=vkeep(m0,ab0)*d1*t;*s1=vkeep(m1,ab1)*d0*t;}              /* half of the slope, that is all the step needs */

/* MUSCL-Hancock with the van Leer limiter and HLL fluxes, four cells at a time. Boundary fluxes must be set before the call.
 * The first pass goes from the cells to the fluxes and keeps everything in between in registers, the second one updates the cells. */
INL void step(PipeNet*restrict N,const int tap){
  const int n=N->nc;const vec one=vset(1),half=vset(0.5),zero=vset(0);
  Prim c=prim_load(N,0),p=c,qp;p.r=vset(N->r[0]);p.u=vset(c.u[0]);p.P=vset(c.P[0]);p.y=vset(c.y[0]);qp=p;
  for(int i=0;i<=n;i+=4){
    const Prim x=prim_load(N,i+4);const vec on=vload(N->on+i),G=vload(N->g+i),h=half*vload(N->k+i);vec s0,s1,s2,s3;
    /* limited slopes (halved), half-step evolution, values at both faces */
    slopes(vleft(p.r,c.r),c.r,vright(c.r,x.r),vleft(p.y,c.y),c.y,vright(c.y,x.y),on,&s0,&s3);
    slopes(vleft(p.u,c.u),c.u,vright(c.u,x.u),vleft(p.P,c.P),c.P,vright(c.P,x.P),on,&s1,&s2);
    const vec h2=h+h;vec c0=c.r-h2*(c.u*s0+c.r*s1),c1=c.u-h2*(c.u*s1+s2*c.v),c2=c.P-h2*(c.u*s2+G*c.P*s1),c3=c.y-h2*c.u*s3;
    if(tap){const vec dA=h*(vload(N->ar+i)-vload(N->al+i))*c.u;c0-=c.r*dA;c2-=G*c.P*dA;}
    const vmask ok=(vmask)(c0-vabs(s0)>vset(0.01))&(vmask)(c2-vabs(s2)>vset(500));
    const Prim l={vsel(ok,c0-s0,c.r),vsel(ok,c1-s1,c.u),vsel(ok,c2-s2,c.P),vsel(ok,c3-s3,c.y),one};
    const Prim q={vsel(ok,c0+s0,c.r),vsel(ok,c1+s1,c.u),vsel(ok,c2+s2,c.P),vsel(ok,c3+s3,c.y),one};
    /* HLL flux at the face between cell i-1 and i */
    const vec rl=vleft(qp.r,q.r),ul=vleft(qp.u,q.u),pl=vleft(qp.P,q.P),yl=vleft(qp.y,q.y),rr=l.r,ur=l.u,pr=l.P;
    const vec gi=vload(N->gi+i),iv=G/(rl*rr),cl=vsqrt(pl*rr*iv),cr=vsqrt(pr*rl*iv);
    const vec sl=vmin(vmin(ul-cl,ur-cr),zero),sr=vmax(vmax(ul+cl,ur+cr),zero);   /* clamping at zero gives the supersonic cases without branches */
    const vec ml=rl*ul,mr=rr*ur,El=pl*gi+half*ml*ul,Er=pr*gi+half*mr*ur,d=one/(sr-sl),ss=sl*sr,x0=(sr*ml-sl*mr+ss*(rr-rl))*d;
    vstore(N->F[0]+i,x0);vstore(N->F[1]+i,(sr*(ml*ul+pl)-sl*(mr*ur+pr)+ss*(mr-ml))*d);
    vstore(N->F[2]+i,(sr*ul*(El+pl)-sl*ur*(Er+pr)+ss*(Er-El))*d);vstore(N->F[3]+i,x0*vsel((vmask)(x0>zero),yl,l.y));
    if(tap)vstore(N->V+i,c.P);
    p=c;c=x;qp=q;}
  /* The face right of a pipe's last cell borders its gap cell, the face right of the gap cell is the next pipe's left end.
   * The two boundary faces are therefore always different array entries. */
  for(int j=0;j<N->np;j++){const Pipe*p=&N->p[j];int a=p->s,b=p->s+p->n;
    for(int q=0;q<4;q++){N->F[q][a]=(real)p->f[0][q];N->F[q][b]=(real)p->f[1][q];}}
  if(N->hasX)fuel_step(N,tap);
  /* update with wall friction and heat transfer. 1e-18 keeps gas at rest from decaying into slow denormal numbers */
  const vec tiny=vset((real)1e-18),Ri=vset((real)(1/RG));
  for(int i=0;i<n;i+=4){
    const vec K=vload(N->k+i),r0=vload(N->r+i),m0=vload(N->m+i),E0=vload(N->E+i),Y0=vload(N->Y+i);vec dr,dm,dE,dY;
#define FACE(q) const vec a##q=vload(N->F[q]+i),b##q=vload(N->F[q]+i+1);
    FACE(0)FACE(1)FACE(2)FACE(3)
    if(tap){const vec a=vload(N->al+i),b=vload(N->ar+i);         /* spec 5.2: the wall of a cone pushes on the gas with p dA/dx */
      dr=a0*a-b0*b;dm=a1*a-b1*b+vload(N->V+i)*(b-a);dE=a2*a-b2*b;dY=a3*a-b3*b;}
    else{dr=a0-b0;dm=a1-b1;dE=a2-b2;dY=a3-b3;}
    const vec R=vmax(r0+K*dr,vset((real)0.02)),M=m0+K*dm+tiny,e=E0+K*dE,ri=one/R,u=M*ri,au=vabs(u),T=vload(N->gm+i)*vmax(e-half*M*u,vset(1000))*ri*Ri;
    const vec f=vload(N->kf+i)*vmax(au,vset((real)PIPE_VISCOUS));   /* friction, below 0.01 per step: 1/(1+f) = 1-f+f*f */
    vstore(N->r+i,R);vstore(N->m+i,M*(one-f+f*f));vstore(N->Y+i,Y0+K*dY+tiny);
    vstore(N->E+i,e+vload(N->kh+i)*R*(au+vset(8))*(vload(N->Tw+i)-T));}   /* the kinetic energy lost to friction stays as heat */
}
/* The wool evens out differences in gas speed between neighbouring cells, like a very thick gas would. A wave loses nu k^2/2 of its amplitude per second. Solved implicitly, so it is stable
 * for any strength. Momentum is kept, and the energy the wave loses becomes heat, because the total energy of the cell stays. */
void pipe_wool(PipeNet*N,int ip){
  const Pipe*p=&N->p[ip];if(!(p->wool>0))return;const int n=p->n,s=p->s;const double q=p->wool*N->dt/(p->dx*p->dx);double c[MAXCELL/2],d[MAXCELL/2];if(n>MAXCELL/2)return;
  for(int i=0;i<n;i++){const double r=N->r[s+i],a=i?q*0.5*(r+N->r[s+i-1]):0,b=i<n-1?q*0.5*(r+N->r[s+i+1]):0,den=r+a+b-(i?a*c[i-1]:0);c[i]=b/den;d[i]=(N->m[s+i]+(i?a*d[i-1]:0))/den;}
  double u=0;for(int i=n-1;i>=0;i--){u=d[i]+(i<n-1?c[i]*u:0);N->m[s+i]=(real)(u*N->r[s+i]);}
}
void net_step(PipeNet*N){if(N->tapered)step(N,1);else step(N,0);}

/* Velocities below are positive OUT of the pipe. Outgoing wave: p* + rho c v* = J.
 * Outflow: p* = p0. Inflow: isentropic acceleration from the reservoir, with an entry loss. */
double pipe_reservoir(PipeNet*N,int ip,int end,double p0,double T0,double y0){
  Pipe*p=&N->p[ip];double w[4];pipe_prim(N,end_cell(p,end),w);
  double g=p->g,gm=g-1,sg=end?1:-1,v=sg*w[1],c=m_sqrt(g*w[2]/w[0]),Z=w[0]*c,J=w[2]+Z*v,ps,vs,rs,ys;
  if(J>=p0){ps=p0;vs=(J-ps)/Z;rs=w[0]*m_pow(ps/w[2],1/g);double cs=m_sqrt(g*ps/rs);
    if(vs>cs){vs=cs;ps=dmax(p0,J-Z*vs);rs=w[0]*m_pow(ps/w[2],1/g);}ys=w[3];}
  else{double c02=g*RG*T0,B=gm/2*ENTRY_LOSS_K/c02,vm=m_sqrt(c02*2/(g+1)),a=p0*g*ENTRY_LOSS_K/2/c02,
      V=dmin(vm,(m_sqrt(Z*Z+4*a*(p0-J))-Z)/(2*a));            /* start from the small-velocity (quadratic) solution */
    for(int it=0;it<6;it++){                                   /* Newton on p0*(1-B V^2)^(g/(g-1)) = J + Z V */
      double q=dmax(0.05,1-B*V*V),t=m_pow(q,1/gm),P=p0*t*q,dP=-p0*g*ENTRY_LOSS_K*V/c02*t;
      double Vn=clampd(V-(P-J-Z*V)/(dP-Z),0,vm),dV=m_abs(Vn-V);V=Vn;if(dV<1e-3)break;}
    double q=dmax(0.05,1-gm/2*V*V/c02),qk=dmax(0.05,1-B*V*V);
    ps=p0*m_pow(qk,g/gm);rs=ps/(RG*T0*q);vs=-V;ys=y0;}
  double u=sg*vs,*f=p->f[end];f[0]=rs*u;f[1]=rs*u*u+ps;f[2]=u*(g/gm*ps+0.5*rs*u*u);f[3]=f[0]*ys;f[4]=J>=p0?f[0]*N->X[end_cell(p,end)]/w[0]:0;return vs;
}

void pipe_massflow(PipeNet*N,int ip,int end,double jf,double T,double y){
  Pipe*p=&N->p[ip];double w[4];pipe_prim(N,end_cell(p,end),w);
  double u=jf/w[0],Z=m_sqrt(p->g*w[2]*w[0]),sg=end?1:-1,*f=p->f[end];
  f[0]=jf;f[1]=dmax(2000,w[2]-sg*Z*(u-w[1]))+jf*u;f[2]=jf*p->g*RG/(p->g-1)*T;f[3]=jf*y;f[4]=0;
}

void pipe_port(PipeNet*N,int ip,int end,double jf,double je,double jy,double jx){
  Pipe*p=&N->p[ip];double w[4];pipe_prim(N,end_cell(p,end),w);
  double u=jf/w[0],Z=m_sqrt(p->g*w[2]*w[0]),sg=end?1:-1,*f=p->f[end];
  f[0]=jf;f[1]=dmax(2000,w[2]-sg*Z*(u-w[1]))+jf*u;f[2]=je;f[3]=jy;f[4]=jx;
}

double net_mass(const PipeNet*N){double M=0;for(int j=0;j<N->np;j++){const Pipe*p=&N->p[j];
  for(int i=p->s;i<p->s+p->n;i++)M+=N->r[i]*N->ca[i]*p->dx;}return M;}

void vol_init(Vol*v,double V,double g,double T,double y,double p){v->V=V;v->g=g;v->m=p*V/RG/T;v->E=p*V/(g-1);v->Y=y*v->m;v->X=0;v->dm=v->dE=v->dY=v->dX=0;}
void vol_step(Vol*v,double dt){v->m=dmax(v->m+dt*v->dm,1e-7);v->E=dmax(v->E+dt*v->dE,1);v->Y=clampd(v->Y+dt*v->dY,0,v->m);v->X=clampd(v->X+dt*v->dX,0,v->m-v->Y);v->dm=v->dE=v->dY=v->dX=0;}
void tap_read(const PipeNet*N,int ip,int cell,Vol*v){
  const Pipe*p=&N->p[ip];const int i=p->s+cell;const double V=N->ca[i]*p->dx,r=N->r[i],u=N->m[i]/r;v->V=V;v->g=p->g;v->m=r*V;v->E=dmax(500/(p->g-1),N->E[i]-0.5*r*u*u)*V;v->Y=N->Y[i]*V;v->X=N->X[i]*V;v->dm=v->dE=v->dY=v->dX=0;}
/* gas that leaves takes its speed along, gas that enters from the side has none in the direction of the pipe */
void tap_write(PipeNet*N,int ip,int cell,Vol*v){
  const Pipe*p=&N->p[ip];const int i=p->s+cell;const double k=N->dt/v->V,u=N->m[i]/N->r[i],out=dmin(0,v->dm);
  N->r[i]=(real)dmax(0.02,N->r[i]+k*v->dm);N->m[i]+=(real)(k*out*u);N->E[i]+=(real)(k*(v->dE+0.5*u*u*out));N->Y[i]+=(real)(k*v->dY);N->X[i]+=(real)(k*v->dX);}
/* The gas in the neck of a side resonator is a mass that swings on the spring of the gas in the volume behind it. Spec 7.5: f = c/(2 pi) sqrt(A/(V L)) */
#define NECK_LOSS 1.5         /* -  dynamic pressures lost when gas enters and leaves the neck */
void neck_step(Vol*a,Vol*b,double A,double L,double*flow,double dt){
  double f=*flow;const Vol*s=f>0?a:b;f=(f+dt*A/L*(vol_p(a)-vol_p(b)))/(1+dt*NECK_LOSS/2*m_abs(f)*s->V/(s->m*A*L));
  *flow=f=clampd(f,-0.2*b->m/dt,0.2*a->m/dt);s=f>0?a:b;const double h=f*s->g*RG/(s->g-1)*vol_T(s),y=f*s->Y/s->m,x=f*s->X/s->m;
  a->dm-=f;a->dE-=h;a->dY-=y;a->dX-=x;b->dm+=f;b->dE+=h;b->dY+=y;b->dX+=x;}
/* the same boundary as pipe_reservoir */
void pipe_volumes(PipeNet*N,int n,const VolEnd*q,Vol*vol){
  real vp[MAXVOL_ENDS],vt[MAXVOL_ENDS],vy[MAXVOL_ENDS];int last=0;for(int k=0;k<n;k++)if(q[k].vol>last)last=q[k].vol;
  for(int i=0;i<=last;i++){const Vol*v=&vol[i];const double p=vol_p(v),im=1/v->m;vp[i]=(real)p;vt[i]=(real)(p*v->V*im);vy[i]=(real)(v->Y*im);}   /* pressure, R*T, burned share */
  for(int k=0;k<n;k+=4){
    real a[10][4];for(int j=0;j<4;j++){const VolEnd*o=&q[k+j<n?k+j:n-1];const Pipe*p=&N->p[o->pipe];const int i=end_cell(p,o->end),v=o->vol;
      a[0][j]=N->r[i];a[1][j]=o->end?N->m[i]:-N->m[i];a[2][j]=N->E[i];a[3][j]=N->Y[i];a[4][j]=N->gm[i];a[5][j]=N->gi[i];a[6][j]=vp[v];a[7][j]=vt[v];a[8][j]=vy[v];a[9][j]=N->g[i];}
    const vec one=vset(1),half=vset(0.5),r=vload(a[0]),ri=one/r,v=vload(a[1])*ri,gm=vload(a[4]),gi=vload(a[5]),g=vload(a[9]),p0=vload(a[6]),RT=vload(a[7]);
    const vec P=vmax(gm*(vload(a[2])-half*r*v*v),vset(500)),c=vsqrt(g*P*ri),Z=r*c,J=P+Z*v,ig=one/g;const vmask out=(vmask)(J>=p0);
    vec ps=p0,vs=vset(0),rs=r,ys=vload(a[3])*ri;
    if(vany(out)){                                             /* the pipe blows out against the pressure of the volume, at most at the speed of sound */
      vs=(J-p0)/Z;rs=r*vpow(p0/P,ig);const vec cs=vsqrt(g*p0/rs);const vmask fast=(vmask)(vs>cs)&out;
      if(vany(fast)){const vec p2=vmax(p0,J-Z*cs),r2=r*vpow(p2/P,ig);vs=vsel(fast,cs,vs);ps=vsel(fast,p2,ps);rs=vsel(fast,r2,rs);}}
    if(vany(~out)){                                            /* gas from the volume speeds up into the pipe, with an entry loss */
      const vec c02=g*RT,L=vset(ENTRY_LOSS_K)/c02,B=half*gm*L,vm=vsqrt(c02*vset(2)/(g+one)),h=p0*g*L*half,zero=vset(0);
      vec V=vmin(vm,(vsqrt(Z*Z+vset(4)*h*vmax(p0-J,zero))-Z)/(h+h));   /* start from the small-velocity (quadratic) solution */
      for(int it=0;it<6;it++){                                 /* Newton on p0*(1-B V^2)^(g/(g-1)) = J + Z V */
        const vec x=vmax(vset(0.05),one-B*V*V),t=vpow(x,gi),W=vmin(vmax(V+(p0*t*x-J-Z*V)/(p0*g*L*V*t+Z),zero),vm),d=vabs(W-V);V=W;if(!vany((vmask)(d>vset(0.002))&~out))break;}
      const vec e=vmax(vset(0.05),one-half*gm*V*V/c02),x=vmax(vset(0.05),one-B*V*V),pi=p0*vpow(x,g*gi);
      ps=vsel(out,ps,pi);rs=vsel(out,rs,pi/(RT*e));vs=vsel(out,vs,-V);ys=vsel(out,ys,vload(a[8]));}
    real f[4][4];const vec m=rs*vs;vstore(f[0],m);vstore(f[1],m*vs+ps);vstore(f[2],vs*(g*gi*ps+half*m*vs));vstore(f[3],m*ys);
    for(int j=0;j<4&&k+j<n;j++){const VolEnd*o=&q[k+j];Pipe*p=&N->p[o->pipe];Vol*w=&vol[o->vol];double*F=p->f[o->end],s=o->end?1:-1,A=p->Ae[o->end],m=f[0][j],x=m*(m>0?N->X[end_cell(p,o->end)]/N->r[end_cell(p,o->end)]:w->X/w->m);
      F[0]=s*m;F[1]=f[1][j];F[2]=s*f[2][j];F[3]=s*f[3][j];F[4]=s*x;double o1=1;
      if(p->open<1&&!o->end){o1=p->open;double q[4];pipe_prim(N,end_cell(p,0),q);const double wall=q[2]-m_sqrt(p->g*q[2]*q[0])*q[1];   /* a valve that is partly open: part of the end is a wall */
        F[0]*=o1;F[2]*=o1;F[3]*=o1;F[4]*=o1;F[1]=o1*F[1]+(1-o1)*dmax(2000,wall);}
      w->dm+=o1*A*m;w->dE+=o1*A*f[2][j];w->dY+=o1*A*f[3][j];w->dX+=o1*A*x;}}
}
