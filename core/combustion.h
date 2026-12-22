/* combustion.h - Wiebe burn curves, cycle variation, Woschni wall heat loss. Spec 3.4, 3.5, 5.1. */
#ifndef COMBUSTION_H
#define COMBUSTION_H
#include "m.h"
#define WIEBE_A     5.0
#define CA50_FRAC   0.5176    /* - (ln2/5)^(1/3): part of the burn duration at which half has burned */
#define DIESEL_PREMIX 0.08    /* -  premixed share of the diesel burn [T] */
/* Common rail diesel [T]: ignition delay after Watson, tau = 3.45 ms * p^-1.02 * exp(2100/T), p in atm */
INL double delay_rate(double p,double T){return 1000/3.45*m_exp(1.02*m_log(p/PATM)-2100/T);}
#define COLD_CHARGE 1.2e-3    /* 1/K  outside air here is always 25 C. In a cold engine the charge would be cold too, and compression multiplies that: this much less temperature at ignition per K of cooler engine */
#define PREP_SHARE  0.65      /* -  share of the fuel injected during the delay that has mixed well enough to burn at once */
#define PREP_TIME   1.8e-4    /* s  and how fast it does. This jump in pressure is the clatter */
#define MIX_RPM     2000.0    /* rpm  speed at which the mixing time of the preset holds. Faster engines stir more */
#define PILOT_MAX   0.35      /* -  the pilot is never more than this share of the fuel */
#define EFF_SI      0.965     /* -  petrol combustion efficiency when not rich */
#define EFF_CI      0.985
/* burned fraction for z = (angle - start)/duration */
INL double wiebe_si(double z){return z<=0?0:1-m_exp(-WIEBE_A*z*z*z);}
INL double wiebe_ci(double z){if(z<=0)return 0;double z1=z/0.22;
  return DIESEL_PREMIX*(1-m_exp(-5*z1*z1*m_sqrt(z1)))+(1-DIESEL_PREMIX)*(1-m_exp(-4.5*m_pow(z,1.7)));}
/* Slower burn with much residual gas (idle). No effect below 10% residual, so full load is untouched. [T] */
#define RESID_FREE  0.10      /* -  */
#define RESID_SLOW  1.0       /* -  extra duration per unit of residual fraction above RESID_FREE */
/* Standard deviations of the random changes per cycle at full and at very low charge [T] */
typedef struct{double dur,ca50,fuel;}VarCfg;
static const VarCfg VAR_FULL={0.05,1.5,0.012},VAR_IDLE={0.15,4.8,0.05};   /* -, deg, - */
/* Woschni heat transfer coefficient [W/m2K] */
INL double woschni(double B02,double p,double T,double w){           /* B02 = 3.26*bore^-0.2 */
  return B02*m_exp(0.8*m_log(p*1e-3*dmax(w,0.1))-0.55*m_log(T));}
#endif
