/* vehicle.h - the car as a load: clutch, gears, springy drive shafts, mass, air drag, rolling resistance, slope, brakes. Spec 4.6. */
#ifndef VEHICLE_H
#define VEHICLE_H
#include "ecu.h"
enum{SHIFT_NONE,SHIFT_OPEN,SHIFT_MATCH};
typedef struct{
  double v,dist,acc;                                           /* m/s, m, m/s2 */
  double twist,grip,T;                                         /* drive shafts as felt at the crank rad, clutch 0 open .. 1 closed, torque it takes from the crank Nm */
  double gas,timer,since;                                      /* pedal after the driver's foot has been corrected for a gear change 0..1, time in this phase of it s, time since the last one s */
  double tRun,t100;                                            /* time since the car moved off s, time it needed to 100 km/h s (0 = not reached) */
  int gear,want,phase,locked;                                  /* gear 0 = neutral; locked = clutch and shaft turn together */
}Car;
void car_init(Car*q,const Cfg*c);
/* gives the torque the car takes from the crank. J = inertia of the crank. Call before ecu_step has seen q->gas for the next step */
double car_step(Car*q,const Cfg*c,Controls*k,const Ecu*u,double w,double J,double dt);
#endif
