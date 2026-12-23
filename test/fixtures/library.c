extern int required_value;
static volatile int private_bias = 3;
int exported_count = 7;

int public_total(void) {
    return exported_count + private_bias + required_value;
}
