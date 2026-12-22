/* bench.h - helpers shared by the native tests and the command line tool */
#ifndef BENCH_H
#define BENCH_H
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "../engine.h"
static int load_cfg(const char*id,Cfg*c){
  char path[256];snprintf(path,sizeof path,"build/presets/%s.txt",id);FILE*f=fopen(path,"r");
  if(!f){fprintf(stderr,"cannot open %s (run: node tools/flatten.ts)\n",path);exit(2);}
  static double x[1024];int n=0;while(n<1024&&fscanf(f,"%lf",&x[n])==1)n++;fclose(f);
  int e=cfg_parse(c,x,n);if(e){fprintf(stderr,"%s: preset stream error %d\n",id,e);exit(2);}return 0;}
/* fixed speed run like engine_ref.c: warm up, then average over `cycles` */
static Stats bench_(Engine*e,const Cfg*c,double fs,double dx,double rpm,double thr,int cycles,int fixed){
  engine_init(e,c,fs,dx);e->k=(Controls){.ignition=1,.mode=MODE_FIXED,.managed=0,.pedal=thr,.target=rpm,.fixedBoost=fixed,.quick=1,.warmRate=1};
  e->v[0].E=PATM*(1+c->boost)*c->Vpl/0.4;e->v[0].m=PATM*(1+c->boost)*c->Vpl/RG/c->Tint;
  if(!fixed){e->w=rpm*PI/30;air_prime(e);}
  double cyc=60*c->cycRev/rpm*fs;long warm=(long)(fmax(30,rpm/30/c->cycRev*1.2)*cyc),meas=(long)(cycles*cyc);
  for(long s=0;s<warm;s++)engine_step(e);
  if(!fixed)for(int i=0;i<12;i++){double w=e->a.st[0].w;for(long s=0;s<meas;s++)engine_step(e);if(fabs(e->a.st[0].w/fmax(w,1)-1)<.003)break;}  /* a turbo at low engine speed needs longer to settle */
  e->k.quick=0;Totals a=e->tot;
  for(long s=0;s<meas;s++)engine_step(e);Stats r;engine_stats(e,&a,&e->tot,&r);return r;}
/* with the boost set from outside, for the numbers of the reference kernel, and with the real compressors */
static Stats bench(Engine*e,const Cfg*c,double fs,double dx,double rpm,double thr,int cycles){return bench_(e,c,fs,dx,rpm,thr,cycles,1);}
static void print_stats(const char*id,double thr,const Stats*s){
  printf("%-15s rpm %5.0f thr %.2f | T %6.1f Nm P %6.1f kW | VE %.3f IMEPn %5.2f PMEP %5.2f FMEP %4.2f BMEP %5.2f bar | pmax %5.1f bar Texh %4.0f K | BSFC %4.0f g/kWh BTE %4.1f%% | heatloss %4.1f%%\n",
    id,s->rpm,thr,s->torque,s->power/1000,s->ve,s->imep,s->pmep,s->fmep,s->bmep,s->pmax,s->texh,s->bsfc,s->bte,s->heat);}
static int bad_num(double x){union{double d;uint64_t u;}v;v.d=x;return ((v.u>>52)&0x7ff)==0x7ff;}
#endif
