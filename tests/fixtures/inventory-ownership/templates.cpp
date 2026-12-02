namespace api {
template<class T> struct Box {
    template<class U> void visit(U) {}
    void push();
};
template<class T> void Box<T>::push() {}
}
namespace other { void Detached::push() {} }
