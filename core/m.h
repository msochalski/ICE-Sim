/* m.h - constants and small math functions. No libc needed, so native and WASM builds run the same code.
 * Accuracy is about 1e-10 relative for log/exp/pow and 1e-9 absolute for sin/cos. */
#ifndef M_H
#define M_H
#include <stdint.h>
#ifndef REAL
#define REAL float            /* precision of the 1D pipe cells. Cylinders and volumes always use double. */
#endif
typedef REAL real;

#define PI    3.14159265358979323846
#define RG    287.0           /* J/kg/K  gas constant used for every mixture */
#define PATM  101325.0        /* Pa */
#define TATM  298.0           /* K */
#define DEG   (PI/180.0)      /* rad per degree */

#define INL static inline __attribute__((always_inline))
INL double dmin(double a,double b){return a<b?a:b;}
INL double dmax(double a,double b){return a>b?a:b;}
INL double clampd(double x,double a,double b){return x<a?a:(x>b?b:x);}
INL double m_sqrt(double x){return __builtin_sqrt(x);}
INL double m_abs(double x){return __builtin_fabs(x);}

INL double m_log(double x){
  union{double d;uint64_t u;}v;v.d=x;
  int e=(int)((v.u>>52)&0x7ff)-1023;
  v.u=(v.u&0xfffffffffffffULL)|0x3ff0000000000000ULL;
  if(v.d>1.4142135623730951){v.d*=0.5;e++;}
  double s=(v.d-1)/(v.d+1),z=s*s;
  return e*0.69314718055994530942+2*s*(1+z*(1/3.+z*(1/5.+z*(1/7.+z*(1/9.+z*(1/11.))))));
}
INL double m_exp(double x){
  x=clampd(x,-700,700);
  double k=x*1.4426950408889634;int i=(int)(k+(k>=0?0.5:-0.5));
  double r=x-i*0.69314718055994530942;
  double p=1+r*(1+r*(1/2.+r*(1/6.+r*(1/24.+r*(1/120.+r*(1/720.+r*(1/5040.+r*(1/40320.))))))));
  union{double d;uint64_t u;}v;v.u=(uint64_t)(i+1023)<<52;return p*v.d;
}
INL double m_pow(double x,double y){return x<=0?0:m_exp(y*m_log(x));}

/* sine and cosine of an angle in degrees */
INL void m_sincosd(double deg,double*s,double*c){
  double k=deg*(1/90.);int q=(int)(k+(k>=0?0.5:-0.5));
  double r=(deg-q*90.0)*DEG,z=r*r;
  double sn=r*(1+z*(-1/6.+z*(1/120.+z*(-1/5040.+z*(1/362880.)))));
  double cs=1+z*(-1/2.+z*(1/24.+z*(-1/720.+z*(1/40320.+z*(-1/3628800.)))));
  switch(q&3){case 0:*s=sn;*c=cs;break;case 1:*s=cs;*c=-sn;break;case 2:*s=-sn;*c=-cs;break;default:*s=-cs;*c=sn;}
}
INL double m_sin(double rad){double s,c;m_sincosd(rad/DEG,&s,&c);return s;}
INL double m_cos(double rad){double s,c;m_sincosd(rad/DEG,&s,&c);return c;}

/* wrap an angle that is at most one cycle out of range into 0..720 */
/* An angle that ran away (over 16 million degrees, infinite, not a number) becomes 0: counting it down would take forever, and the thread
 * could not notice the breakdown. The bits are tested because fast math lets the compiler assume that such numbers never come. */
INL double wrap720(double a){union{double d;uint64_t u;}v;v.d=a;if(((v.u>>52)&0x7ff)>1047)return 0;while(a>=720)a-=720;while(a<0)a+=720;return a;}

/* 32-bit generator for noise and cycle variation */
typedef struct{uint32_t s;}Rng;
INL double rng_uni(Rng*r){r->s=r->s*1664525u+1013904223u;return (double)(int32_t)r->s*(1/2147483648.0);}  /* -1..1 */
INL double rng_gauss(Rng*r){double a=0;for(int i=0;i<6;i++)a+=rng_uni(r);return a*0.70710678;}             /* sigma 1, bounded at 4.2 */
#endif
