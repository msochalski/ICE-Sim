/* cylinder.h - what happens to the closed charge, the same for four-stroke, rotary and two-stroke: burn timing, knock, heat release, wall heat. Spec 3.4, 3.5, 3.9. */
#ifndef CYLINDER_H
#define CYLINDER_H
#include "engine.h"
#include "gas.h"
#include "knock.h"
#define MISFIRE_RICH 0.6      /* -  lambda, spec 3.4: outside these limits a petrol mixture does not catch fire */
#define MISFIRE_LEAN 1.6
#define MISFIRE_RESID 0.75    /* -  nor does it with this much burned gas in it. Engines with wide cams idle above one half [T] */
#define LEAN_SLOW 1.6         /* -  longer burn per unit of lambda outside 0.82 to 1.03 [T] */
#define WALL_COOL 1.0         /* K/K  cylinder walls follow the coolant */

/* the charge of this cycle is known: decide timing and burn length. y->mf = fuel, y->air = air, y->resid = burned share */
INL void burn_plan(Engine*e,Cyl*y,double rpm,int fuel,int burn){
  const Cfg*c=&e->c;const Geo*g=&e->g;Ecu*u=&e->u;Totals*t=&e->tot;const int man=e->k.managed&&!c->diesel;
    if(y->F>0){y->mf+=y->F;if(c->kind!=KIND_TWO)t->fuel-=y->F;y->m-=y->F;t->massFuel-=y->F;y->F=0;}   /* fuel that came back with the burned gas gets another chance */
    double slow=1;
    if(man){double lam=y->mf>1e-9?y->air/(y->mf*c->AFRstoich):9;y->lam=lam;y->afr=lam*c->AFRstoich;
      if(burn&&y->mf>1e-9&&(lam<MISFIRE_RICH||lam>MISFIRE_LEAN||y->resid>MISFIRE_RESID)){burn=0;t->nmiss+=fuel;}
      slow+=LEAN_SLOW*(dmax(0,lam-1.03)+dmax(0,0.82-lam));if(lam<5){t->lam+=lam;t->nlam++;}}
    double d=slow*(c->dur0+c->durN*rpm/1000)*(1+RESID_SLOW*dmax(0,y->resid-RESID_FREE)),ca=c->ca50+u->dca50;
    if(man&&c->nlater)ca+=cfg_later(c,rpm)*clampd((vol_p(&e->v[0])/(PATM*(1+(c->nstage?cfg_boost(c,rpm):0)))-0.65)/0.3,0,1);   /* base map over speed and load */
    if(!c->diesel){ca-=e->k.advance;if(e->k.knock==KNOCK_GUARD){ca+=y->ret;y->ret=dmax(0,y->ret-ECU.knockBack*60*c->cycRev/dmax(rpm,60));}else y->ret=0;}
    if(e->k.variation&&c->var>0){                              /* no two cycles burn the same */
      double full=clampd((y->air/(PATM/RG/TATM*g->Vd)-0.15)/0.6,0,1);
      if(c->diesel)full=0.5+0.5*full;                          /* always lean and hot, so steadier at idle */
      d*=dmax(0.5,1+c->var*(VAR_IDLE.dur+(VAR_FULL.dur-VAR_IDLE.dur)*full)*rng_gauss(&e->rng));
      double sc=c->var*(VAR_IDLE.ca50+(VAR_FULL.ca50-VAR_IDLE.ca50)*full);if(c->diesel)sc*=0.3;ca+=sc*rng_gauss(&e->rng);
      y->mf*=1+c->var*(VAR_IDLE.fuel+(VAR_FULL.fuel-VAR_IDLE.fuel)*full)*rng_gauss(&e->rng);}
    y->dur=d;y->th0=c->diesel?ca:ca-CA50_FRAC*d;y->burn=burn;if(c->kind!=KIND_TWO)t->fuel+=y->mf;t->air+=y->air;
    if(c->diesel&&c->injTime>0){y->th0=c->soi-c->soiRpm*rpm/1000+(e->k.variation&&c->var>0?0.25*c->var*rng_gauss(&e->rng):0);y->mp=e->k.noPilot?0:dmin(c->pilot,PILOT_MAX*y->mf);
      y->late=y->th0-c->pilotLead*rpm*6;y->inj=y->wait=y->prem=0;y->lit=0;}
    /* the gas the flame has not reached: evaporating fuel has cooled it */
    if(!c->diesel){y->lp0=m_log(y->p/PATM);y->Tu0=y->T-(c->di?EVAP_DI:EVAP_PORT)*c->latent*y->mf/(y->m*CP_CHARGE);y->kn=0;}}
INL void end_gas(Engine*e,Cyl*y,int i,double th,double dt){
  const Cfg*c=&e->c;Totals*t=&e->tot;
  /* the flame has not reached this part yet: does it ignite by itself? */
  if(!c->diesel&&!((e->steps+i)&(e->each-1))&&y->mf>0&&y->burn&&!y->knock&&!y->out&&(th>c->cycDeg-90||th<140)&&y->xb<KNOCK_XB){
    double lp=m_log(y->p/PATM),Tu=y->Tu0*m_exp(KNOCK_G*(lp-y->lp0));y->kn+=e->each*dt*knock_rate(e->knScale,lp,Tu);
    if(y->kn>=1&&e->k.knock!=KNOCK_OFF){y->knock=1;double rest=1-y->xb;
      double f=knock_freq(c->B,y->T)*dt,q=m_exp(-PI*f/KNOCK_Q),dp=0.3*rest*y->mf*c->LHV*EFF_SI/y->V;   /* pressure rise if the rest burned at once */
      y->ringA=2*q*m_cos(2*PI*f);y->ringB=-q*q;y->ring=0;y->ringV=-KNOCK_RING*dp*m_sin(2*PI*f)/q;
      y->ret=dmin(ECU.knockMax,y->ret+ECU.knockStep*(0.5+1.5*rest));t->nknock++;t->knockSum+=rest;e->sev=dmax(e->sev,rest);}}
  if(y->ringA!=0){double r=y->ringA*y->ring+y->ringB*y->ringV;y->ringV=y->ring;y->ring=r;if(m_abs(r)+m_abs(y->ringV)<50)y->ring=y->ringV=y->ringA=0;}}
/* the exhaust opens: what has not burned by now leaves with the gas */
INL void leftover(Engine*e,Cyl*y,double rpm){
  const Cfg*c=&e->c;Ecu*u=&e->u;Totals*t=&e->tot;const int man=e->k.managed&&!c->diesel;
  y->out=1;y->knLast=y->kn;double left=(1-(y->burn?y->xb:0))*y->mf;
    if(y->mf>0&&left>0.02*y->mf&&!c->diesel){y->m+=left;y->F+=left;t->massFuel+=left;e->h.mOut+=left;e->h.burning=2;e->N.hasX=1;}
    if(man)u->lamS+=(clampd(y->lam,0.7,1.5)-u->lamS)*dmin(0.5,60*c->cycRev/dmax(rpm,60)/(e->nc*ECU.lamT));}
/* diesel with injection: fuel comes in at the rate of the nozzle, waits for its ignition delay, then the prepared part burns at once and the rest as fast as it finds air. Spec 5.1 */
INL double diesel_release(Engine*e,Cyl*y,double thc,double dt){
  const Cfg*c=&e->c;Totals*t=&e->tot;if(y->mf<=0||!y->burn||y->out||e->noBurn||y->xb>=1||thc<dmin(y->th0,y->late)||thc>170)return 0;
  const double rpm=dmax(m_abs(engine_rpm(e)),30),q=c->injRate/(6*rpm);   /* kg per degree */
  double in=clampd((thc-y->late)*q,0,y->mp)+clampd((thc-y->th0)*q,0,y->mf-y->mp),mb=y->xb*y->mf;y->inj=in;if(in<=0)return 0;
  if(!y->lit){y->wait+=dt*delay_rate(y->p,y->T*(1-COLD_CHARGE*dmax(0,T_WARM-e->h.Tc)));if(y->wait<1)return 0;y->lit=1;y->prem=PREP_SHARE*in;}
  double air=clampd(1-mb*c->AFRstoich/dmax(y->air,1e-9),0,1),a=y->prem*dmin(1,dt/PREP_TIME),b=dmax(0,in-mb-y->prem)*dmin(1,dt/c->mixTime*m_sqrt(rpm/MIX_RPM)*air);
  y->prem-=a;double m=dmin(a+b,y->mf-mb);if(m<=0)return 0;
  y->xb+=m/y->mf;y->Y=dmin(y->m,y->Y+m*c->AFRstoich);y->m+=m;t->massFuel+=m;return m*c->LHV*EFF_CI;}
/* thc = angle after firing TDC, negative before it. Returns the heat of this step [J] */
INL double heat_release(Engine*e,Cyl*y,double thc,double dth,double dt){
  const Cfg*c=&e->c;Totals*t=&e->tot;double dQ=0;if(c->diesel&&c->injTime>0)return dth>0?diesel_release(e,y,thc,dt):0;
  if(y->mf>0&&y->burn&&!y->out&&dth>0&&!e->noBurn&&thc>=y->th0-1&&(thc<y->th0+2.2*y->dur||y->knock)){
    double z=(thc+dth-y->th0)/y->dur,xb=c->diesel?wiebe_ci(z):wiebe_si(z),d=xb-y->xb;
    if(y->knock){double k=dt/KNOCK_BURN;d=dmax(d,(1-y->xb)*k/(1+k));xb=y->xb+d;}
    if(d>0){double lam=y->afr/c->AFRstoich,ec=c->diesel?EFF_CI:EFF_SI*c->burnEff*dmin(1,lam/0.98);
      y->xb=xb;dQ=d*y->mf*c->LHV*ec;double my=c->diesel?d*y->mf*c->AFRstoich:d*y->air;
      y->Y=dmin(y->m,y->Y+my);y->m+=d*y->mf;t->massFuel+=d*y->mf;}}
  return dQ;}
/* heat to the walls [W]. Sp = mean piston speed, or what stands for it in a rotary. The coefficient is worked out every few steps and follows the pressure in between */
INL double wall_heat(Engine*e,Cyl*y,int i,int open,double Sp,double thc){
  const Cfg*c=&e->c;const Geo*g=&e->g;if(e->noHeat)return 0;
  if(!((e->steps+i)&(e->each-1))){double C1=open?6.18:2.28,C2=thc>y->th0&&thc<140&&y->mf>0?3.24e-3:0,pm=0;if(C2>0)pm=y->pr*m_pow(y->Vr/y->V,1.33);
    double wg=C1*Sp+C2*g->Vd*y->Tr/(y->pr*y->Vr)*dmax(0,y->p-pm);y->hWall=c->heatK*woschni(e->B02,y->p,y->T,wg);y->pWall=1/y->p;}
  double h=y->hWall*(0.2+0.8*y->p*y->pWall),As=g->rotary?2*g->Ap+2*y->V/c->rotW:2*g->Ap*1.1+PI*c->B*(y->V-g->Vc)/g->Ap;return h*As*(y->T-c->Tw-WALL_COOL*(e->h.Tc-T_WARM));}
#endif
