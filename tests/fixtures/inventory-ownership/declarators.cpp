struct Api {
  int (*factory(double))(int);
  int (*callback)(int);
};
int (*Api::factory(double))(int) { return nullptr; }
int named [[deprecated]] (int value) { return value; }
