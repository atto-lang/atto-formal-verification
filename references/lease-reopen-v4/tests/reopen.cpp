#include "../src/lease.hpp"
#include <atomic>
#include <barrier>
#include <cstdlib>
#include <iostream>
#include <new>
#include <thread>
#include <vector>
using atto_reference::Owner;
#define CHECK(x) do { if (!(x)) { std::cerr << "FAIL " << __LINE__ << ": " << #x << '\n'; std::abort(); } } while (0)
// Test-only replacement allocator. Only explicitly armed threads intercept one allocation.
static thread_local int inject=0;
static std::atomic<bool> entered=false, proceed=false;
[[gnu::noinline]] void* operator new(std::size_t n) {
    int mode=std::exchange(inject,0);
    if (mode==1) throw std::bad_alloc();
    if (mode==2) { entered.store(true,std::memory_order_release); while (!proceed.load(std::memory_order_acquire)) std::this_thread::yield(); }
    if (auto p=std::malloc(n?n:1)) return p;
    throw std::bad_alloc();
}
[[gnu::noinline]] void operator delete(void* p) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete(void* p,std::size_t) noexcept { std::free(p); }
int main() {
    Owner owner;
    for (unsigned i=0;i<256;++i) {
        auto e=owner.epoch(); CHECK(owner.fence(e)); CHECK(owner.reclaim(e));
        inject=1;
        try { (void)owner.reopen(e); CHECK(false); } catch(const std::bad_alloc&) {}
        CHECK(inject==0); CHECK(owner.epoch().domain==e.domain); CHECK(owner.epoch().generation==e.generation);
        CHECK(owner.active()==0); CHECK(!owner.acquire(e)); CHECK(!owner.reclaim(e)); CHECK(owner.reopen(e));
        auto l=owner.acquire(owner.epoch()); CHECK(l); CHECK(l->read()==0);
    }
    for(unsigned i=0;i<128;++i) {
        auto e=owner.epoch(); CHECK(owner.fence(e)); CHECK(owner.reclaim(e));
        entered=false; proceed=false; bool lost=false;
        std::thread delayed([&]{inject=2; lost=!owner.reopen(e);});
        while(!entered.load(std::memory_order_acquire)) std::this_thread::yield();
        CHECK(owner.epoch().generation==e.generation); CHECK(!owner.acquire(e));
        CHECK(owner.reopen(e)); auto next=owner.epoch(); CHECK(next.generation==e.generation+1);
        auto l=owner.acquire(next); CHECK(l); l->write(123);
        CHECK(owner.fence(next)); l.reset(); CHECK(owner.reclaim(next)); CHECK(owner.reopen(next));
        auto newest=owner.epoch(); auto keep=owner.acquire(newest); CHECK(keep); keep->write(456);
        proceed.store(true,std::memory_order_release); delayed.join();
        CHECK(lost); CHECK(owner.epoch().generation==newest.generation); CHECK(keep->read()==456); CHECK(owner.active()==1);
    }
    for(unsigned i=0;i<128;++i) {
        auto e=owner.epoch(); CHECK(owner.fence(e)); CHECK(owner.reclaim(e));
        std::barrier start(9); std::atomic<unsigned> wins=0; std::vector<std::thread> t;
        for(unsigned j=0;j<8;++j)t.emplace_back([&]{start.arrive_and_wait();if(owner.reopen(e))++wins;});
        start.arrive_and_wait(); for(auto& x:t)x.join(); CHECK(wins==1); CHECK(owner.epoch().generation==e.generation+1);
    }
    std::cout<<"PASS allocation_failures=256 delayed_stale_reopens=128 contests=128 contenders=1024\n";
}
