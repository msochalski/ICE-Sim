/* simd.h - four numbers at once, for the pipe solver. WASM uses its own instructions, native builds the vector types of the compiler. */
#ifndef SIMD_H
#define SIMD_H
#include "m.h"
#ifdef __wasm__
#include <wasm_simd128.h>
typedef __f32x4 vec;typedef __i32x4 vmask;
INL int vany(vmask m){return wasm_v128_any_true((v128_t)m);}
INL vec vload(const real*p){return (vec)wasm_v128_load(p);}
INL void vstore(real*p,vec a){wasm_v128_store(p,(v128_t)a);}
INL vec vset(real a){return (vec)wasm_f32x4_splat(a);}
INL vec vmin(vec a,vec b){return (vec)wasm_f32x4_pmin((v128_t)a,(v128_t)b);}
INL vec vmax(vec a,vec b){return (vec)wasm_f32x4_pmax((v128_t)a,(v128_t)b);}
INL vec vabs(vec a){return (vec)wasm_f32x4_abs((v128_t)a);}
INL vec vsqrt(vec a){return (vec)wasm_f32x4_sqrt((v128_t)a);}
INL vec vsel(vmask m,vec a,vec b){return (vec)wasm_v128_bitselect((v128_t)a,(v128_t)b,(v128_t)m);}
INL vec vkeep(vmask m,vec a){return (vec)wasm_v128_and((v128_t)a,(v128_t)m);}
#else
#if REAL_IS_DOUBLE
typedef long long vint;
#define V_SQRT __builtin_sqrt
#else
typedef int vint;
#define V_SQRT __builtin_sqrtf
#endif
typedef real vec __attribute__((vector_size(4*sizeof(real))));
typedef real vecu __attribute__((vector_size(4*sizeof(real)),aligned(sizeof(real)),may_alias));
typedef vint vmask __attribute__((vector_size(4*sizeof(real))));
INL int vany(vmask m){return (m[0]|m[1]|m[2]|m[3])!=0;}
INL vec vload(const real*p){return *(const vecu*)p;}
INL void vstore(real*p,vec a){*(vecu*)p=a;}
INL vec vset(real a){return (vec){a,a,a,a};}
INL vec vsel(vmask m,vec a,vec b){return (vec)((m&(vmask)a)|(~m&(vmask)b));}
INL vec vkeep(vmask m,vec a){return (vec)(m&(vmask)a);}
INL vec vmin(vec a,vec b){return vsel(a<b,a,b);}
INL vec vmax(vec a,vec b){return vsel(a>b,a,b);}
INL vec vabs(vec a){return vsel(a<vset(0),-a,a);}
INL vec vsqrt(vec a){for(int i=0;i<4;i++)a[i]=V_SQRT(a[i]);return a;}
#endif
/* x^y for x > 0, about 2e-7 relative in single precision */
#if REAL_IS_DOUBLE
INL vec vpow(vec x,vec y){for(int i=0;i<4;i++)x[i]=m_pow(x[i],y[i]);return x;}
#else
INL vec vpow(vec x,vec y){
  const vmask b=(vmask)x-0x3f3504f3,e=b>>23;const vec m=(vec)((vmask)x-(e<<23)),s=(m-vset(1))/(m+vset(1)),z=s*s,E=__builtin_convertvector(e,vec);   /* m = 0.707 .. 1.414 */
  const vec a=y*s*(vset(2)+z*(vset(2/3.f)+z*(vset(2/5.f)+z*(vset(2/7.f)+z*vset(2/9.f))))),t=y*E+a*vset(1.44269504f);
  const vmask n=__builtin_convertvector(vmin(vmax(t,vset(-120)),vset(120))+vset(128.5f),vmask)-128;const vec N=__builtin_convertvector(n,vec);
  const vec r=((y*E-N)+a*vset(1.44269504f))*vset(0.693147181f);
  return (vset(1)+r*(vset(1)+r*(vset(1/2.f)+r*(vset(1/6.f)+r*(vset(1/24.f)+r*(vset(1/120.f)+r*vset(1/720.f)))))))*(vec)((n+127)<<23);}
#endif
/* 2^x, about 0.01% off, for reaction speeds */
#if REAL_IS_DOUBLE
INL vec vexp2(vec x){for(int i=0;i<4;i++)x[i]=m_exp(x[i]*0.69314718055994531);return x;}
#else
INL vec vexp2(vec x){
  x=vmin(vmax(x,vset(-100)),vset(100));const vmask n=__builtin_convertvector(x+vset(128),vmask)-128;const vec f=x-__builtin_convertvector(n,vec);
  return (vset(1)+f*(vset(0.6931472f)+f*(vset(0.2402265f)+f*(vset(0.0555041f)+f*vset(0.0096181f)))))*(vec)((n+127)<<23);}
#endif
/* lanes 0 .. n-1 */
INL vmask vfirst(int n){return (vmask){-(n>0),-(n>1),-(n>2),-(n>3)};}
/* the neighbours to the left and right of every lane: p, c and n are three groups of four in a row */
#define vleft(p,c)  __builtin_shufflevector(p,c,3,4,5,6)
#define vright(c,n) __builtin_shufflevector(c,n,1,2,3,4)
#endif
