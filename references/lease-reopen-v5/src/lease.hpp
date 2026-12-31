#pragma once
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <limits>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <stop_token>
#include <utility>
namespace atto_reference {
class Owner final {
    static constexpr unsigned capacity = 64;
    static constexpr auto max = std::numeric_limits<std::uint64_t>::max();
    inline static std::atomic<std::uint64_t> next_domain{1};
    static std::uint64_t reserve_domain() {
        auto n = next_domain.load(std::memory_order_relaxed);
        for (;;) {
            if (!n || n == max) throw std::overflow_error("owner identity exhausted");
            if (next_domain.compare_exchange_weak(n,n+1,std::memory_order_relaxed)) return n;
        }
    }
    enum class Phase { open, fenced, reclaimed };
    struct State {
        std::mutex lock;
        const std::uint64_t domain = reserve_domain();
        std::uint64_t generation = 1, next_ticket = 1;
        Phase phase = Phase::open;
        std::array<std::uint64_t,capacity> tickets{};
        unsigned active = 0;
        bool reopening = false;
        std::unique_ptr<std::array<std::uint64_t,capacity>> data = std::make_unique<std::array<std::uint64_t,capacity>>();
    };
    std::shared_ptr<State> state_ = std::make_shared<State>();
public:
    struct Epoch { std::uint64_t domain, generation; };
    class Lease final {
        friend class Owner;
        std::shared_ptr<State> state_;
        unsigned slot_ = 0;
        std::uint64_t ticket_ = 0;
        Lease(std::shared_ptr<State> s,unsigned slot,std::uint64_t ticket) noexcept : state_(std::move(s)),slot_(slot),ticket_(ticket) {}
        void validate_locked() const {
            if (!state_->data || state_->tickets[slot_] != ticket_ || ticket_ == 0) throw std::logic_error("invalid lease");
        }
    public:
        Lease() noexcept = default;
        Lease(const Lease&) = delete;
        Lease& operator=(const Lease&) = delete;
        Lease(Lease&& other) noexcept : state_(std::move(other.state_)),slot_(other.slot_),ticket_(std::exchange(other.ticket_,0)) {}
        Lease& operator=(Lease&& other) noexcept {
            if (this != &other) { reset(); state_=std::move(other.state_); slot_=other.slot_; ticket_=std::exchange(other.ticket_,0); }
            return *this;
        }
        ~Lease() { reset(); }
        explicit operator bool() const noexcept { return bool(state_); }
        void reset() noexcept {
            auto s=std::move(state_); auto t=std::exchange(ticket_,0);
            if (!s) return;
            std::lock_guard guard(s->lock);
            if (!t || s->tickets[slot_]!=t || !s->active) std::terminate();
            s->tickets[slot_]=0; --s->active;
        }
        std::uint64_t read() const {
            if (!state_) throw std::logic_error("moved lease");
            std::lock_guard guard(state_->lock); validate_locked(); return (*state_->data)[slot_];
        }
        void write(std::uint64_t value) {
            if (!state_) throw std::logic_error("moved lease");
            std::lock_guard guard(state_->lock); validate_locked(); (*state_->data)[slot_]=value;
        }
    };
    Owner() = default;
    Owner(const Owner&) = delete;
    Owner& operator=(const Owner&) = delete;
    Owner(Owner&&) = delete;
    Owner& operator=(Owner&&) = delete;
    ~Owner() { std::lock_guard guard(state_->lock); if (state_->phase==Phase::open) state_->phase=Phase::fenced; }
    Epoch epoch() const { std::lock_guard guard(state_->lock); return {state_->domain,state_->generation}; }
    unsigned active() const { std::lock_guard guard(state_->lock); return state_->active; }
    std::optional<Lease> acquire(Epoch e) {
        auto s=state_; std::lock_guard guard(s->lock);
        if (e.domain!=s->domain || e.generation!=s->generation || s->phase!=Phase::open || s->next_ticket==max || s->active==capacity) return std::nullopt;
        for (unsigned i=0;i<capacity;++i) if (!s->tickets[i]) {
            auto t=s->next_ticket++; s->tickets[i]=t; ++s->active;
            (*s->data)[i]=0; return Lease(s,i,t);
        }
        std::terminate();
    }
    bool fence(Epoch e) {
        std::lock_guard guard(state_->lock); auto& s=*state_;
        if (e.domain!=s.domain || e.generation!=s.generation || s.phase!=Phase::open) return false;
        s.phase=Phase::fenced; return true;
    }
    bool reclaim(Epoch e) {
        std::lock_guard guard(state_->lock); auto& s=*state_;
        if (e.domain!=s.domain || e.generation!=s.generation || s.phase!=Phase::fenced || s.active) return false;
        s.data.reset(); s.phase=Phase::reclaimed; return true;
    }
    // Cooperative cancellation is scoped to this call's stop token. One
    // preparer per owner, including while cancelled storage is being freed.
    bool reopen(Epoch e, std::stop_token stop = {}) {
        auto state=state_;
        auto& s=*state;
        auto eligible=[&] { return e.domain==s.domain && e.generation==s.generation && s.phase==Phase::reclaimed && s.generation!=max; };
        struct Reservation {
            State& state;
            bool armed=false;
            ~Reservation() noexcept {
                if (armed) {
                    std::lock_guard guard(state.lock);
                    state.reopening=false;
                }
            }
        } reservation{s};
        {
            std::lock_guard guard(s.lock);
            if (!eligible() || s.reopening || stop.stop_requested()) return false;
            s.reopening=true;
            reservation.armed=true;
        }
        // Declaration order matters: destroy uncommitted storage BEFORE the
        // reservation destructor permits another preparer.
        auto fresh=std::make_unique<std::array<std::uint64_t,capacity>>();
        std::lock_guard guard(s.lock);
        if (!eligible() || stop.stop_requested()) return false;
        s.data=std::move(fresh); ++s.generation; s.next_ticket=1; s.phase=Phase::open;
        s.reopening=false; reservation.armed=false;
        return true;
    }
};
}
