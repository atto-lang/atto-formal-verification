/* MODEL_ONLY: native abstract transition, not an allocator. */
#include <stdio.h>
int main(void) {
  unsigned g,p,u,a,op,req,id;
  int n;
  while ((n=scanf("%u %u %u %u %u %u %u",&g,&p,&u,&a,&op,&req,&id))==7) {
    if (g<1 || g>3 || p>2 || u>3 || a>3 || (a&~u) || op>4 || id>1 || (p==2 && a)) return 2;
    unsigned bit=1u<<id, ok=0;
    switch(op) {
    case 0: if(p==0 && req==g && !(u&bit)){u|=bit;a|=bit;ok=1;} break;
    case 1: if(req==g && (a&bit)){a&=~bit;ok=1;} break;
    case 2: if(p==0){p=1;ok=1;} break;
    case 3: if(p==1 && a==0){p=2;ok=1;} break;
    case 4: if(p==2 && g<3){g++;p=0;u=a=0;ok=1;} break;
    }
    printf("%u %u %u %u %u\n",ok,g,p,u,a);
  }
  return n==EOF?0:2;
}
