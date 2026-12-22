/* knock.h - self-ignition of the gas that the flame has not reached yet. Spec 3.9. Not in the reference kernel, tested by itself in core/test/test.c. */
#ifndef KNOCK_H
#define KNOCK_H
#include "m.h"
#define KNOCK_G    0.24812    /* -     (g-1)/g of the unburned gas with g = 1.33: it is squeezed by the flame without mixing */
#define KNOCK_XB   0.90       /* -     later than this there is too little left to matter */
#define KNOCK_BURN 1.5e-4     /* s     the rest burns almost at once [T] */
#define KNOCK_RING 0.35       /* -     share of the sudden pressure rise that ends up ringing in the chamber [T] */
#define KNOCK_Q    22.0       /* -     sharpness of that ringing: it dies away within a few milliseconds [T] */
#define EVAP_PORT  0.5        /* -     share of the evaporation heat that is taken from the charge, not from hot walls [T] */
#define EVAP_DI    0.85       /* -     the same with injection straight into the cylinder [T] */
#define CP_CHARGE  1050.0     /* J/kg K */
/* 1/tau [1/s] of the formula tau = 0.01768 (ON/100)^3.402 p^-1.7 exp(3800/T). lp = ln(p/1 atm), T = unburned gas temperature */
INL double knock_scale(double octane){return 1/(0.01768*m_pow(octane*0.01,3.402));}
INL double knock_rate(double scale,double lp,double Tu){return scale*m_exp(1.7*lp-3800/Tu);}
/* first sideways mode of a round chamber [Hz] */
INL double knock_freq(double bore,double T){return 1.841*m_sqrt(1.28*RG*T)/(PI*bore);}
#endif
