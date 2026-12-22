/* crank.h - slider-crank geometry, friction and crank speed. Spec 3.1, 3.7, 3.8. */
#ifndef CRANK_H
#define CRANK_H
#include "m.h"
typedef struct{double a,l,d,smax,Ap,Vd,Vc;}Geo;
INL void geo_init(Geo*g,double B,double S,double rod,double CR,double d){
  g->a=S/2;g->l=rod;g->d=d;g->Ap=PI*B*B/4;g->smax=m_sqrt((g->a+rod)*(g->a+rod)-d*d);
  double smin=m_sqrt((rod-g->a)*(rod-g->a)-d*d);g->Vd=g->Ap*(g->smax-smin);g->Vc=g->Vd/(CR-1);}
/* V [m3], dV/dtheta [m3/rad]; s1 = ds/dtheta [m/rad], s2 = d2s/dtheta2 [m/rad2] of the piston pin height */
INL void geo_eval(const Geo*g,double deg,double*V,double*dV,double*s1,double*s2){
  double sn,cs;m_sincosd(deg,&sn,&cs);double u=g->a*sn-g->d,u1=g->a*cs,u2=-g->a*sn,q=m_sqrt(g->l*g->l-u*u),qi=1/q;
  *V=g->Vc+g->Ap*(g->smax-(g->a*cs+q));*s1=-g->a*sn-u*u1*qi;*s2=-g->a*cs-(u1*u1+u*u2)*qi-u*u*u1*u1*qi*qi*qi;*dV=-g->Ap**s1;}
/* Chen-Flynn friction mean effective pressure [bar]; pmax in bar, Sp in m/s */
INL double fmep_bar(double f,double pmax,double Sp){return f*(0.4+0.005*pmax+0.09*Sp+0.0009*Sp*Sp);}
/* Advance the crank speed. Tf is a friction magnitude: it always opposes motion and can hold the crank still. */
INL double crank_step(double w,double T,double Tf,double J,double dt){
  double wn=w+T/J*dt,h=Tf/J*dt;return wn>h?wn-h:(wn<-h?wn+h:0);}
#endif
