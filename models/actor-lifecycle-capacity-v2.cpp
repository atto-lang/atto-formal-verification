// MODEL_ONLY: finite, atomic transition system. No runtime refinement claim.
#include <array>
#include <compare>
#include <cstdint>
#include <iostream>
#include <map>
#include <queue>
#include <string>
#include <vector>
#include <algorithm>
enum Phase { Fresh, Reserved, Running, Draining, Terminal, Reclaimed, RolledBack };
enum Outcome { None, Normal, Cancelled, Panicked };
enum Fault { Good, Overbook, EarlyJoin, EarlyFree, LostWork, DuplicateNotice, EarlySlotRelease, WrongOutcome };
struct Actor {
    int phase=Fresh, outcome=None, admitted=0, completed=0, abandoned=0, pin=0, notices=0, joined=0, slot=0;
    auto operator<=>(const Actor&) const = default;
};
using State=std::array<Actor,3>;
struct Edge { State next; std::string action; };
int used(const State& s) { int n=0; for(auto a:s)n+=a.slot; return n; }
bool ended(const Actor& a){return a.phase==Terminal||a.phase==Reclaimed;}
std::string invariant(const State& s){
    if(used(s)>2)return "supervisor capacity";
    for(auto a:s){
        if(a.completed+a.abandoned>a.admitted||a.admitted>1)return "message accounting";
        if(a.notices>1)return "duplicate notice";
        if(a.joined&&(!ended(a)||a.notices!=1))return "join before terminal notice";
        if(ended(a)&&(a.outcome==None||a.completed+a.abandoned!=a.admitted))return "unsettled accepted work";
        if(ended(a)&&a.outcome==Normal&&a.abandoned)return "normal drain abandoned work";
        if(a.phase==Reclaimed&&a.pin)return "reclaim with live pin";
        if(a.phase==Fresh||a.phase==Reserved||a.phase==RolledBack){if(a.admitted||a.pin||a.notices||a.joined||a.outcome!=None)return "unpublished actor exposed";}
        if(a.phase==Reserved||a.phase==Running||a.phase==Draining|| (ended(a)&&!a.notices)){if(!a.slot)return "slot released before notice";}
        else if(a.slot)return "slot leaked";
        if(!ended(a)&&(a.notices||a.outcome!=None))return "nonterminal notice or outcome";
    }
    return {};
}
std::vector<Edge> next(const State& s,Fault fault){
    std::vector<Edge> out;
    for(unsigned i=0;i<s.size();++i){
        const Actor a=s[i];
        auto put=[&](Actor b,const char* action){auto t=s;t[i]=b;out.push_back({t,std::to_string(i)+":"+action});};
        if(a.phase==Fresh&&(used(s)<2||fault==Overbook)){auto b=a;b.phase=Reserved;b.slot=1;put(b,"reserve");}
        if(a.phase==Reserved){auto b=a;b.phase=Running;put(b,"publish");b.phase=RolledBack;b.slot=0;put(b,"rollback");}
        if(a.phase==Running){if(!a.admitted){auto b=a;++b.admitted;put(b,"admit");}if(!a.pin){auto b=a;b.pin=1;put(b,"pin");}auto b=a;b.phase=Draining;put(b,"close");if(fault==EarlyJoin){b=a;b.joined=1;put(b,"early join");}}
        if(a.pin){auto b=a;b.pin=0;put(b,"unpin");}
        if(a.phase==Running||a.phase==Draining){
            if(a.completed<a.admitted){auto b=a;++b.completed;put(b,"complete");}
            for(int reason:{Cancelled,Panicked}){auto b=a;b.phase=Terminal;b.outcome=reason;b.abandoned=b.admitted-b.completed; if(fault==WrongOutcome)b.outcome=Normal;put(b,reason==Cancelled?"cancel":"panic");}
        }
        if(a.phase==Draining&&(a.completed==a.admitted||fault==LostWork)){auto b=a;b.phase=Terminal;b.outcome=Normal;put(b,"finish drain");}
        if(ended(a)&&!a.notices){auto b=a;b.notices=1;b.slot=0;put(b,"deliver notice");if(fault==EarlySlotRelease){b=a;b.slot=0;put(b,"release slot early");}}
        if(ended(a)&&a.notices&&!a.joined){auto b=a;b.joined=1;put(b,"join");}
        if(ended(a)&&a.notices&&fault==DuplicateNotice){auto b=a;++b.notices;put(b,"duplicate notice");}
        if(a.phase==Terminal&&(!a.pin||fault==EarlyFree)){auto b=a;b.phase=Reclaimed;put(b,"reclaim");}
    }
    return out;
}
struct Result {size_t states=0,edges=0,settled=0;std::string failure;std::vector<std::string> trace;};
Result check(Fault fault){
    State initial{};std::map<State,std::pair<State,std::string>> seen;std::queue<State> q;seen.emplace(initial,std::make_pair(initial,""));q.push(initial);Result r;
    while(!q.empty()){
        const auto s=q.front();q.pop();++r.states;
        auto edges=next(s,fault);if(edges.empty()){for(auto a:s)if(a.phase!=RolledBack&&!(a.phase==Reclaimed&&a.joined&&a.notices)){r.failure="unexpected deadlock";return r;}++r.settled;}
        for(const auto& e:edges){++r.edges;auto bad=invariant(e.next);
            // Transition properties: settled outcome immutable, no new work after closing.
            for(unsigned i=0;i<s.size();++i){auto a=s[i],b=e.next[i];if(ended(a)&&a.outcome!=b.outcome)bad="terminal outcome changed";if(a.phase!=Running&&b.admitted>a.admitted)bad="admission outside running";}
            if(!bad.empty()){r.failure=bad;r.trace.push_back(e.action);for(auto p=s;p!=initial;p=seen.at(p).first)r.trace.push_back(seen.at(p).second);std::reverse(r.trace.begin(),r.trace.end());return r;}
            if(seen.emplace(e.next,std::make_pair(s,e.action)).second)q.push(e.next);
        }
    }
    return r;
}
int main(){const auto r=check(Good);std::cout<<"states="<<r.states<<" edges="<<r.edges<<" settled="<<r.settled<<" failure="<<r.failure<<'\n';if(!r.failure.empty()||!r.settled)return 1;
    const std::array expected={"supervisor capacity","join before terminal notice","reclaim with live pin","unsettled accepted work","duplicate notice","slot released before notice","normal drain abandoned work"};
    int i=0;for(auto f:{Overbook,EarlyJoin,EarlyFree,LostWork,DuplicateNotice,EarlySlotRelease,WrongOutcome}){auto m=check(f);if(m.failure!=expected[i++]){std::cerr<<"unexpected mutation result: "<<m.failure<<'\n';return 2;}std::cout<<"rejected: "<<m.failure<<" |";for(auto& step:m.trace)std::cout<<' '<<step;std::cout<<'\n';}
}
