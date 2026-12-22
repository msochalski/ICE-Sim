#include "pipe.h"
void net_init(PipeNet*N,double dt){__builtin_memset(N,0,sizeof*N);N->dt=dt;}

int net_add(PipeNet*N,double L,double D,double dxT,double g,double Tw,double T0,double y){
  int n=(int)(L/dxT+0.5);if(n<4)n=4;
  int s=N->nc?N->nc+1:0;                                       /* leave one gap cell */
  if(N->np>=MAXPIPE||s+n+1>=MAXCELL)return -1;
  Pipe*p=&N->p[N->np];p->s=s;p->n=n;p->L=L;p->D=D;p->A=p->Ae[0]=p->Ae[1]=PI*D*D/4;p->dx=L/n;p->g=g;
  double dt=N->dt,cp=g*RG/(g-1);
  for(int i=s;i<=s+n;i++){                                     /* the last one is the gap cell after this pipe */
    int in=i<s+n;
    N->r[i]=PATM/RG/T0;N->m[i]=0;N->E[i]=PATM/(g-1);N->Y[i]=y*(PATM/RG/T0);
    N->g[i]=g;N->k[i]=in?dt/p->dx:0;N->on[i]=(in&&i>s&&i<s+n-1)?1:0;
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

#define RMAX(a,b) ((a)>(b)?(a):(b))
#define RMIN(a,b) ((a)<(b)?(a):(b))
/* Unburned fuel is carried along by the mass flux. A simple first order step is enough. Runs before the density changes */
INL void fuel_step(PipeNet*restrict N,const int tap){
  const int n=N->nc;real*restrict X=N->X,*restrict w=N->W[4],*restrict f=N->F[4];const real*restrict r=N->r,*restrict x0=N->F[0],*restrict k=N->k;
  for(int i=0;i<=n;i++)w[i]=X[i]/r[i];
  for(int i=1;i<=n;i++){real a=w[i-1],b=w[i],m=x0[i];f[i]=m*(m>0?a:b);}
  for(int j=0;j<N->np;j++){const Pipe*p=&N->p[j];f[p->s]=(real)p->f[0][4];f[p->s+p->n]=(real)p->f[1][4];}
  if(tap){for(int i=0;i<n;i++)X[i]+=k[i]*(f[i]*N->al[i]-f[i+1]*N->ar[i])+(real)1e-18;}
  else for(int i=0;i<n;i++)X[i]+=k[i]*(f[i]-f[i+1])+(real)1e-18;
}

/* MUSCL-Hancock with the van Leer limiter and HLL fluxes. Boundary fluxes must be set before the call. */
INL void step(PipeNet*restrict N,const int tap){
  const int n=N->nc;
  real*restrict r=N->r,*restrict m=N->m,*restrict E=N->E,*restrict Y=N->Y;
  const real*restrict g=N->g,*restrict k=N->k,*restrict on=N->on,*restrict al=N->al,*restrict ar=N->ar;
  real*restrict w0=N->W[0],*restrict w1=N->W[1],*restrict w2=N->W[2],*restrict w3=N->W[3];
  real*restrict l0=N->L[0],*restrict l1=N->L[1],*restrict l2=N->L[2],*restrict l3=N->L[3];
  real*restrict q0=N->R[0],*restrict q1=N->R[1],*restrict q2=N->R[2],*restrict q3=N->R[3];
  real*restrict f0=N->F[0],*restrict f1=N->F[1],*restrict f2=N->F[2],*restrict f3=N->F[3];
  const real half=0.5,one=1,two=2,zero=0;
  for(int i=0;i<=n;i++){real ri=one/r[i],u=m[i]*ri,P=(g[i]-one)*(E[i]-half*m[i]*u);
    w0[i]=r[i];w1[i]=u;w2[i]=RMAX(P,(real)500);w3[i]=Y[i]*ri;}
  /* limited slopes, half-step evolution, face values */
#define SLOPE(w,s) real s;{real a=w[i]-w[i-1],b=w[i+1]-w[i],ab=a*b;s=ab>zero?two*ab/(a+b):zero;s*=on[i];}
  for(int i=1;i<n;i++){
    SLOPE(w0,s0)SLOPE(w1,s1)SLOPE(w2,s2)SLOPE(w3,s3)
    real R=w0[i],u=w1[i],P=w2[i],h=half*k[i];
    real c0=R-h*(u*s0+R*s1),c1=u-h*(u*s1+s2/R),c2=P-h*(u*s2+g[i]*P*s1),c3=w3[i]-h*u*s3;
    if(tap){real dA=h*(ar[i]-al[i])*u;c0-=R*dA;c2-=g[i]*P*dA;}
    real a0=c0-half*s0,b0=c0+half*s0,a2=c2-half*s2,b2=c2+half*s2;
    int ok=(RMIN(a0,b0)>(real)0.01)&(RMIN(a2,b2)>(real)500);
    l0[i]=ok?a0:R;q0[i]=ok?b0:R;l2[i]=ok?a2:P;q2[i]=ok?b2:P;
    l1[i]=ok?c1-half*s1:u;q1[i]=ok?c1+half*s1:u;l3[i]=ok?c3-half*s3:w3[i];q3[i]=ok?c3+half*s3:w3[i];}
  l0[0]=q0[0]=w0[0];l1[0]=q1[0]=w1[0];l2[0]=q2[0]=w2[0];l3[0]=q3[0]=w3[0];
  l0[n]=q0[n]=w0[n];l1[n]=q1[n]=w1[n];l2[n]=q2[n]=w2[n];l3[n]=q3[n]=w3[n];
  /* HLL flux at the face between cell i-1 and i */
  for(int i=1;i<=n;i++){
    real G=g[i],gi=one/(G-one),rl=q0[i-1],ul=q1[i-1],pl=q2[i-1],rr=l0[i],ur=l1[i],pr=l2[i],yl=q3[i-1],yr=l3[i];
#if REAL_IS_DOUBLE
    real cl=__builtin_sqrt(G*pl/rl),cr=__builtin_sqrt(G*pr/rr);
#else
    real cl=__builtin_sqrtf(G*pl/rl),cr=__builtin_sqrtf(G*pr/rr);
#endif
    real a=ul-cl,b=ur-cr,sl=RMIN(a,b),c=ul+cl,d=ur+cr,sr=RMAX(c,d);
    sl=RMIN(sl,zero);sr=RMAX(sr,zero);                         /* clamping gives the supersonic cases without branches */
    real ml=rl*ul,mr=rr*ur,El=pl*gi+half*ml*ul,Er=pr*gi+half*mr*ur,iv=one/(sr-sl),ss=sl*sr;
    real x0=(sr*ml-sl*mr+ss*(rr-rl))*iv;
    f0[i]=x0;
    f1[i]=(sr*(ml*ul+pl)-sl*(mr*ur+pr)+ss*(mr-ml))*iv;
    f2[i]=(sr*ul*(El+pl)-sl*ur*(Er+pr)+ss*(Er-El))*iv;
    f3[i]=x0*(x0>zero?yl:yr);}
  /* The face right of a pipe's last cell borders its gap cell, the face right of the gap cell is the next pipe's left end.
   * The two boundary faces are therefore always different array entries. */
  for(int j=0;j<N->np;j++){const Pipe*p=&N->p[j];int a=p->s,b=p->s+p->n;
    for(int q=0;q<4;q++){N->F[q][a]=(real)p->f[0][q];N->F[q][b]=(real)p->f[1][q];}}
  if(N->hasX)fuel_step(N,tap);
  /* update with wall friction and heat transfer. 1e-18 keeps gas at rest from decaying into slow denormal numbers */
  const real*restrict kf=N->kf,*restrict kh=N->kh,*restrict Tw=N->Tw;const real Ri=(real)(1/RG);
  for(int i=0;i<n;i++){real K=k[i];
    real a=tap?al[i]:one,b=tap?ar[i]:one;                      /* spec 5.2: the wall of a cone pushes on the gas with p dA/dx */
    real R=r[i]+K*(f0[i]*a-f0[i+1]*b),M=m[i]+K*(f1[i]*a-f1[i+1]*b+(tap?w2[i]*(b-a):zero))+(real)1e-18,e=E[i]+K*(f2[i]*a-f2[i+1]*b);
    Y[i]+=K*(f3[i]*a-f3[i+1]*b)+(real)1e-18;R=RMAX(R,(real)0.02);
    real ri=one/R,u=M*ri,au=u<zero?-u:u,in=e-half*M*u,T=(g[i]-one)*RMAX(in,(real)1000)*ri*Ri;
    r[i]=R;m[i]=M/(one+kf[i]*RMAX(au,(real)PIPE_VISCOUS));                        /* implicit friction. The lost kinetic energy stays as heat */
    E[i]=e+kh[i]*R*(au+(real)8)*(Tw[i]-T);}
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
void pipe_volume(PipeNet*N,int ip,int end,Vol*v){
  pipe_reservoir(N,ip,end,vol_p(v),vol_T(v),v->Y/v->m);
  Pipe*p=&N->p[ip];double*f=p->f[end];double s=(end?1:-1)*p->Ae[end];if(s*f[0]<0)f[4]=f[0]*v->X/v->m;v->dm+=s*f[0];v->dE+=s*f[2];v->dY+=s*f[3];v->dX+=s*f[4];}
