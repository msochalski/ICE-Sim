/* heat.h - fuel that burns late in the exhaust, and the slow temperatures of coolant, oil and exhaust metal. Spec 4.3, 4.4, 7.4. */
#ifndef HEAT_H
#define HEAT_H
#include "config.h"
#include "pipe.h"
#define T_WARM   363.0        /* K  coolant and oil of a warm engine */
#define T_METAL  850.0        /* K  header wall for which the preset gives the wall temperatures of all other exhaust pipes */
typedef struct{
  double Tc,To,Tm;                                             /* coolant, oil, exhaust metal at the headers [K] */
  double cold,fric;                                            /* 0 warm .. 1 at 20 degrees; friction factor from the thick oil */
  double Q0,W0,t;long n;                                       /* counters at the last update */
  double burning;                                              /* s  fuel is still under way in the exhaust */
  double power,Eafter,mAfter;                                  /* heat of the fuel burning in the exhaust now [W, smoothed], in total [J] and its mass [kg] */
  double qMetal;                                               /* W  heat from the exhaust gas into the headers */
  double mOut;                                                 /* unburned fuel that left the cylinders [kg] */
}Heat;
#endif
