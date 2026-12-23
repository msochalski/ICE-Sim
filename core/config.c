#include "config.h"
int cfg_parse(Cfg*c,const double*x,int n){
  const double*e=x+n;int bad=0;
#define NX (x<e?*x++:(bad=1,0.0))
#define NI ((int)NX)
  __builtin_memset(c,0,sizeof*c);
  if(NX!=CFG_MAGIC)return 1;if(NX!=CFG_VERSION)return 2;
  c->ncyl=NI;if(c->ncyl<1||c->ncyl>MAXCYL)return 3;
  c->diesel=NI;c->kind=NI;c->B=NX;c->S=NX;c->rod=NX;c->CR=NX;c->pinOff=NX;
  for(int i=0;i<c->ncyl;i++){c->fire[i]=NX;c->bank[i]=NX;c->bankIx[i]=NI;c->col[i]=NI;c->axial[i]=NX;c->Lex[i]=NX;}
  c->Dex=NX;c->ni=NI;c->ne=NI;c->Di=NX;c->De=NX;c->switchRpm=NX;
  for(int k=0;k<2;k++){CamCfg*q=&c->cam[k];q->ivo=NX;q->ivc=NX;q->evo=NX;q->evc=NX;q->Li=NX;q->Le=NX;}
  c->Lin=NX;c->Din=NX;c->Vpl=NX;c->Dthr=NX;c->intakeGain=NX;
  c->nvol=NI;if(c->nvol>MAXVOL-1)return 4;for(int i=0;i<c->nvol;i++){VolCfg*v=&c->vol[i];v->V=NX;v->g=NX;v->T0=NX;v->y0=NX;}
  c->npipe=NI;if(c->npipe>MAXEXP)return 5;
  for(int i=0;i<c->npipe;i++){ExPipeCfg*p=&c->pipe[i];p->from=NI;p->fromIx=NI;p->to=NI;p->toIx=NI;p->L=NX;p->D=NX;p->g=NX;p->Tw=NX;p->T0=NX;p->y0=NX;p->cell=NX;p->wool=NX;p->valve=NI;}
  c->ntap=NI;if(c->ntap>MAXTAP||c->nvol+c->ntap>MAXVOL-1)return 20;for(int i=0;i<c->ntap;i++){c->tapPipe[i]=NI;c->tapAt[i]=NX;}
  c->nneck=NI;if(c->nneck>MAXNECK)return 19;for(int i=0;i<c->nneck;i++){NeckCfg*k=&c->neck[i];k->a=NI;k->b=NI;k->A=NX;k->L=NX;}c->flapRpm=NX;
  c->nori=NI;if(c->nori>MAXORI)return 6;for(int i=0;i<c->nori;i++){OrificeCfg*o=&c->ori[i];o->a=NI;o->b=NI;o->CdA=NX;o->Tratio=NX;o->stage=NI;o->area=NX;o->areaMin=NX;o->gate=NX;}
  c->nout=NI;if(c->nout>MAXOUT)return 7;
  c->boost=NX;c->Tint=NX;c->nboost=NI;if(c->nboost>MAXBOOST)return 11;for(int i=0;i<c->nboost;i++){c->boostRpm[i]=NX;c->boostBar[i]=NX;}
  c->nch=NI;if(c->nch>MAXCH)return 12;for(int i=0;i<c->nch;i++)c->Vch[i]=NX;c->thrFrom=NI;c->thrTo=NI;
  c->nstage=NI;if(c->nstage>MAXSTAGE)return 13;
  for(int i=0;i<c->nstage;i++){StageCfg*s=&c->st[i];s->kind=NI;s->from=NI;s->to=NI;s->J=NX;s->etaC=NX;s->rc=NX;s->ductA=NX;s->ductL=NX;s->icEps=NX;s->icLoss=NX;
    s->rt=NX;s->etaT=NX;s->ratio=NX;s->Vs=NX;s->lobes=NX;s->leak=NX;s->bypass=NX;s->motor=NX;s->onRpm=NX;s->offRpm=NX;}
  c->relief=NI;c->reliefA=NX;c->reliefDp=NX;
  c->AFR=NX;c->AFRstoich=NX;c->LHV=NX;c->Tw=NX;c->octane=NX;c->latent=NX;c->holdOut=NX;
  c->nlater=NI;if(c->nlater>MAXBOOST)return 14;for(int i=0;i<c->nlater;i++){c->laterRpm[i]=NX;c->laterDeg[i]=NX;}
 
  c->ca50=NX;c->dur0=NX;c->durN=NX;c->var=NX;c->fm=NX;c->J=NX;c->mrec=NX;c->idle=NX;c->redline=NX;c->limiter=NX;c->spark=NI;
  c->stT=NX;c->stRpm=NX;c->di=NI;c->ringTeeth=NX;c->chainTeeth=NX;c->leak=NX;
  c->heatK=NX;c->burnEff=NX;c->ecc=NX;c->rotR=NX;c->rotW=NX;c->apexLeak=NX;c->nport=NI;if(c->nport>MAXPORT)return 15;
  for(int i=0;i<c->nport;i++){PortCfg*p=&c->port[i];p->exhaust=NI;p->open=NX;p->close=NX;p->area=NX;p->ramp=NX;p->onRpm=NX;}
  c->exOpen=NX;c->exOpenLow=NX;c->exWidth=NX;c->trOpen=NX;c->trWidth=NX;c->caseCR=NX;c->reedArea=NX;c->reedHz=NX;c->reedDp=NX;c->scav=NX;
  c->nsec=NI;if(c->nsec>MAXSEC)return 16;for(int i=0;i<c->nsec;i++){c->secL[i]=NX;c->secD0[i]=NX;c->secD1[i]=NX;}c->headerCell=NX;
  c->injTime=NX;c->pilot=NX;c->pilotLead=NX;c->soi=NX;c->soiRpm=NX;c->mixTime=NX;
  c->mass=NX;c->CdA=NX;c->crr=NX;c->wheelR=NX;c->driveEff=NX;c->grip=NX;c->final=NX;c->shift=NX;c->ngear=NI;if(c->ngear<1||c->ngear>MAXGEAR)return 18;for(int i=0;i<c->ngear;i++)c->gear[i]=NX;
  c->endCorr=NX;
  if(NX!=CFG_MAGIC)return 8;                                   /* writer and reader disagree about the order */
  if(bad||x!=e)return bad?9:10;
  const int rot=c->kind==KIND_ROTARY;c->ngrp=rot?c->ncyl/3:c->ncyl;if(rot&&c->ncyl%3)return 17;for(int i=0;i<c->ncyl;i++)c->grp[i]=rot?i/3:i;
  c->turn=rot?2/3.:1;c->cycDeg=c->kind==KIND_TWO?360:720;c->cycRev=c->cycDeg/c->turn/360;
  c->hasFlap=0;for(int i=0;i<c->npipe;i++)c->hasFlap|=c->pipe[i].valve;
  c->Veq=(rot?3*m_sqrt(3)*c->ecc*c->rotR*c->rotW:PI/4*c->B*c->B*c->S)*c->ncyl*2/c->cycRev;
  if(c->injTime>0)c->injRate=c->Veq/c->ncyl*PATM/RG/c->Tint*(1+c->boost)/c->AFR/c->injTime;return 0;
}
double cfg_later(const Cfg*c,double rpm){int n=c->nlater;if(!n)return 0;if(rpm<=c->laterRpm[0]){double s=n>1?(c->laterDeg[0]-c->laterDeg[1])/(c->laterRpm[1]-c->laterRpm[0]):0;return dmin(c->laterDeg[0]+dmax(s,0.006)*(c->laterRpm[0]-rpm),18);}   /* slower still: more time to knock */
 
  for(int i=1;i<n;i++)if(rpm<c->laterRpm[i])return c->laterDeg[i-1]+(c->laterDeg[i]-c->laterDeg[i-1])*(rpm-c->laterRpm[i-1])/(c->laterRpm[i]-c->laterRpm[i-1]);
  return c->laterDeg[n-1];}
double cfg_boost(const Cfg*c,double rpm){
  int n=c->nboost;if(!n)return c->boost;if(rpm<=c->boostRpm[0])return c->boostBar[0]*dmax(0,rpm/c->boostRpm[0]);
  for(int i=1;i<n;i++)if(rpm<c->boostRpm[i])return c->boostBar[i-1]+(c->boostBar[i]-c->boostBar[i-1])*(rpm-c->boostRpm[i-1])/(c->boostRpm[i]-c->boostRpm[i-1]);
  return c->boostBar[n-1];}
