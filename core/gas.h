/* gas.h - in-cylinder gas properties, valve flow, valve lift. Spec 3.2 and 3.3. */
#ifndef GAS_H
#define GAS_H
#include "m.h"
/* e(T) = integral of cv dT from 298 K [J/kg]. y = burned mass fraction. Coefficients [T], J/kg/K */
INL double cvmix(double T,double y){return (1-y)*(655+T*(0.225-3.5e-5*T))+y*(700+T*(0.26-2.0e-5*T));}
INL double e_poly(double T,double a,double b,double c){return T*(a+T*(b*0.5+T*c/3));}
INL double emix(double T,double y){
  const double e0u=298*(655+298*(0.225*0.5+298*-3.5e-5/3)),e0b=298*(700+298*(0.26*0.5+298*-2e-5/3));
  return (1-y)*(e_poly(T,655,0.225,-3.5e-5)-e0u)+y*(e_poly(T,700,0.26,-2e-5)-e0b);}
/* T of the step before is a close first guess, so two Newton steps are exact to 1e-6 K */
INL double Tfrom(double e,double y,double T){for(int i=0;i<2;i++)T=clampd(T-(emix(T,y)-e)/cvmix(T,y),200,3500);return T;}

/* Isentropic nozzle, mass flow [kg/s] from (p0,T0) to p1 through effective area CdA [m2] */
INL double nozzle(double CdA,double p0,double T0,double p1,double g){
  double pc=m_pow(2/(g+1),g/(g-1)),pr=p1/p0;if(pr<pc)pr=pc;
  double a=m_pow(pr,1/g),t=a*a-a*pr;                      /* pr^(2/g) - pr^((g+1)/g) with a single pow */
  return t<=0?0:CdA*p0/m_sqrt(RG*T0)*m_sqrt(2*g/(g-1)*t);}
#define DP_LIN 150.0          /* Pa  below this pressure difference the flow is faded to stop chatter */
INL double flow(double CdA,double pa,double Ta,double pb,double Tb,double g){
  double d=pa-pb,ad=m_abs(d),s=ad<DP_LIN?m_sqrt(ad*(1/DP_LIN)):1;
  return d>=0?s*nozzle(CdA,pa,Ta,pb,g):-s*nozzle(CdA,pb,Tb,pa,g);}

/* The same flow f, driven by the pressure difference d, but with the difference that is left at the end of the step. dpdm = how fast d shrinks per kg moved [Pa/kg].
 * With f^2 = S*d and d_end = d - f*dt*dpdm this is a quadratic equation. A wide opening into a small volume would otherwise move too much in one step and then back again, a loud tone at half the step rate. */
INL double flow_end(double f,double d,double dpdm,double dt){double ad=m_abs(d);if(ad<1e-9)return f;double q=m_abs(f)*dpdm*dt/(2*ad);return f*(m_sqrt(1+q*q)-q);}

#define VALVE_CD    0.66      /* -  discharge coefficient on geometric area [T] */
#define CURTAIN_K   0.95      /* -  usable part of the curtain area */
#define THROAT_K    0.82      /* -  usable part of the valve head area */
INL double valve_area(int n,double D,double L){
  double cur=PI*D*L*CURTAIN_K,seat=PI/4*D*D*THROAT_K;return n*(cur<seat?cur:seat)*VALVE_CD;}
/* lift [m] for x = 0..1 from seat-open to seat-close */
INL double valve_lift(double x,double Lm){
  if(x<=0||x>=1)return 0;double s,c;m_sincosd(180*x,&s,&c);return s<=0?0:Lm*s*m_sqrt(s);}
#endif
