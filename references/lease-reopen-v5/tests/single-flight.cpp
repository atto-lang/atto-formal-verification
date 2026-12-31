#include "../src/lease.hpp"
#include <atomic>
#include <cstdlib>
#include <iostream>
#include <new>
#include <thread>
using atto_reference::Owner;
#define CHECK(x) do { if (!(x)) { std::cerr << "FAIL " << __LINE__ << ": " << #x << '\n'; std::abort(); } } while (0)
static thread_local int inject=0;
static thread_local bool pause_free=false;
static std::atomic<bool> entered=false, proceed=false, freeing=false, free_proceed=false, done=false;
[[gnu::noinline]] void* operator new(std::size_t n) {
    int mode=std::exchange(inject,0);
    if (mode==1) throw std::bad_alloc();
    if (mode==2) { entered.store(true,std::memory_order_release); while (!proceed.load(std::memory_order_acquire)) std::this_thread::yield(); }
    if (auto p=std::malloc(n?n:1)) return p;
    throw std::bad_alloc();
}
[[gnu::noinline]] void operator delete(void* p) noexcept {
    if (std::exchange(pause_free,false)) { freeing.store(true,std::memory_order_release); while (!free_proceed.load(std::memory_order_acquire)) std::this_thread::yield(); }
    std::free(p);
}
[[gnu::noinline]] void operator delete(void* p,std::size_t) noexcept { ::operator delete(p); }
static void no_allocation(Owner& owner,Owner::Epoch e) {
    inject=1; try { CHECK(!owner.reopen(e)); } catch(const std::bad_alloc&) { CHECK(false); } CHECK(inject==1); inject=0;
}
int main() {
    Owner owner;
    for(unsigned i=0;i<128;++i) {
        auto e=owner.epoch(); CHECK(owner.fence(e)); CHECK(owner.reclaim(e));
        std::stop_source already; already.request_stop();
        inject=1; try { CHECK(!owner.reopen(e,already.get_token())); } catch(const std::bad_alloc&) { CHECK(false); } CHECK(inject==1); inject=0;
        inject=1; try { (void)owner.reopen(e); CHECK(false); } catch(const std::bad_alloc&) {}
        CHECK(inject==0); CHECK(owner.epoch().generation==e.generation); CHECK(!owner.acquire(e));
        entered=false; proceed=false; freeing=false; free_proceed=false; done=false;
        std::stop_source cancel; bool published=true;
        std::thread worker([&]{ inject=2; pause_free=true; published=owner.reopen(e,cancel.get_token()); done.store(true,std::memory_order_release); });
        while(!entered.load(std::memory_order_acquire)) std::this_thread::yield();
        for(unsigned j=0;j<8;++j) no_allocation(owner,e);
        CHECK(cancel.request_stop()); no_allocation(owner,e); CHECK(!owner.acquire(e));
        proceed.store(true,std::memory_order_release);
        while(!freeing.load(std::memory_order_acquire)) { CHECK(!done.load(std::memory_order_acquire)); std::this_thread::yield(); }
        // Cancelled allocation still owns its reservation until delete finishes.
        for(unsigned j=0;j<8;++j) no_allocation(owner,e);
        free_proceed.store(true,std::memory_order_release); worker.join();
        CHECK(!published); CHECK(owner.epoch().generation==e.generation); CHECK(!owner.acquire(e));
        CHECK(owner.reopen(e)); CHECK(owner.epoch().generation==e.generation+1);
        auto lease=owner.acquire(owner.epoch()); CHECK(lease); CHECK(lease->read()==0);
    }
    std::cout << "PASS rounds=128 allocation_failures=128 pre_cancelled=128 cancelled_preparations=128 busy_rejections=2176 retries=128\n";
}
