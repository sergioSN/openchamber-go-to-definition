mod price;
use price::calculate as total;

fn main() {
    let amount = total(3);
    println!("{amount}");
}
